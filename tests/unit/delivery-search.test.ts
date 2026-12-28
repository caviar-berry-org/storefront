import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { resolve } from "node:path";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";

const id = (n: number) =>
  "aaaaaaaa-aaaa-aaaa-aaaa-" + String(n).padStart(12, "0");
const city = id(1);
process.env.NOVA_POSHTA_API_KEY = "test-only";

function directory(
  t: TestContext,
  reply: (method: string, props: Record<string, string>) => unknown[],
) {
  const { db } = memoryFirestore();
  const np = serverModule<
    typeof import("../../src/lib/server/delivery/nova-poshta.ts")
  >("src/lib/server/delivery/nova-poshta.ts", {
    "next/cache": { unstable_cache: (fn: unknown) => fn },
    [resolve("src/lib/server/firestore.ts")]: {
      firebaseAdminDatabase: () => db,
    },
  });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const { calledMethod, methodProperties } = JSON.parse(String(init.body));
    calls.push(calledMethod);
    return Response.json({
      success: true,
      data: reply(calledMethod, methodProperties),
    });
  });
  return { ...np, calls, db };
}

const village = {
  Ref: city,
  Description: "Софіївка",
  AreaDescription: "Черкаська",
};
const villages = [
  village,
  {
    ...village,
    Ref: id(2),
    Description: "Софіївка (Черкаська обл., Черкаський р-н)",
  },
];
const places = [
  {
    DeliveryCity: city,
    MainDescription: "Софіївка",
    Area: "Черкаська",
    Region: "Золотоніський",
    Present: "с. Софіївка, Золотоніський р-н, Черкаська обл.",
  },
  {
    DeliveryCity: id(2),
    MainDescription: "Софіївка",
    Area: "Черкаська",
    Region: "Черкаський",
    Present: "с. Софіївка, Черкаський р-н, Черкаська обл.",
  },
  {
    DeliveryCity: city,
    MainDescription: "Інше село",
    Area: "Черкаська",
    Region: "Інший",
    Present: "с. Інше село, Інший р-н, Черкаська обл.",
  },
];
test("districts use only matching settlements and retain delivery city refs", async (t) => {
  const np = directory(t, (method, p) =>
    method === "searchSettlements"
      ? [{ Addresses: places }]
      : p.FindByString === "Софіївка"
        ? villages
        : [],
  );
  for (const q of ["Софіївка", "Софіївка,  Черкаська"]) {
    const list = await np.deliveryOptions("cities", q);
    assert.deepEqual(
      list.map((o) => o.ref),
      [city, id(2)],
    );
    assert.equal(list[0]!.label, places[0]!.Present);
    assert.equal(list[1]!.label, places[1]!.Present);
  }
});
test("incomplete or unavailable settlement data cannot replace city results", async (t) => {
  const np = directory(t, (method) => {
    if (method === "searchSettlements") throw new TypeError();
    return villages;
  });
  assert.deepEqual(
    (await np.deliveryOptions("cities", "Софіївка")).map((o) => o.ref),
    [city, id(2)],
  );
});
test("an exact village beyond the first twenty results remains selectable", async (t) => {
  const rows = Array.from({ length: 24 }, (_, n) => ({
    Ref: id(n),
    Description: "Калинівка (" + n + ")",
    AreaDescription: n === 21 ? "Черкаська" : "Рівненська",
  }));
  const np = directory(t, (method, p) =>
    method === "getCities" ? rows.slice(0, Number(p.Limit)) : [],
  );
  assert.equal((await np.deliveryOptions("cities", "Калинівка")).length, 24);
});

const branch = (n: number) => ({
  Ref: id(n),
  Number: String(n),
  Description: "Відділення №" + n,
  CityRef: city,
  CategoryOfWarehouse: "Branch",
  WarehouseStatus: "Working",
  TypeOfWarehouse: id(500),
  DenyToSelect: "0",
});
test("the exact branch leads address matches without admitting stores or lockers", async (t) => {
  const np = directory(t, (_, p) =>
    p.FindByString === "22"
      ? [
          branch(122),
          { ...branch(23), CategoryOfWarehouse: "Store" },
          branch(22),
          { ...branch(24), CategoryOfWarehouse: "Postomat" },
        ]
      : [],
  );
  assert.deepEqual(
    (await np.deliveryOptions("branches", "№ 22", city)).map((o) => o.ref),
    [id(22), id(122)],
  );
  assert.equal(np.calls.length, 1);
});
test("a full page can recover a missing number without accepting another city", async (t) => {
  const rows = Array.from({ length: 100 }, (_, i) => branch(i + 300));
  const np = directory(t, (_, p) =>
    p.WarehouseId ? [branch(105), { ...branch(106), CityRef: id(2) }] : rows,
  );
  const list = await np.deliveryOptions("branches", "105", city);
  assert.equal(list[0]?.ref, id(105));
  assert.equal(list.length, 101);
  assert.equal(np.calls.length, 2);
});
const street = { Ref: id(5), Description: "Шевченка", StreetsType: "вул." };
const avenue = { ...street, Ref: id(6), StreetsType: "просп." };
test("street types distinguish names and an expired selection resolves by raw name", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const np = directory(t, (method, p) =>
    method === "getCities"
      ? [village]
      : p.FindByString === "Шевченка"
        ? [street, avenue]
        : [],
  );
  await np.deliveryOptions("cities", "Соф");
  const options = await np.deliveryOptions("streets", "Шевченка", city);
  assert.deepEqual(
    options.map((o) => o.label),
    ["вул. Шевченка", "просп. Шевченка"],
  );
  const selected = options[1]!;
  const input = {
    delivery: "courier",
    address: selected.label,
    street: selected.street,
    streetRef: selected.ref,
    cityRef: city,
    house: "12-А",
  };
  now += 600_001;
  assert.equal(
    (await np.resolveDelivery(input))?.destination,
    "просп. Шевченка, 12-А",
  );
  assert.equal(
    (
      await np.db.runTransaction((tx) =>
        np.resolveDelivery(input, tx as FirebaseFirestore.Transaction),
      )
    )?.destination,
    "просп. Шевченка, 12-А",
  );
});
test("prefixes and mobile apostrophes preserve the requested street type", async (t) => {
  const np = directory(t, (_, p) =>
    p.FindByString === "Лук'ян"
      ? [street, avenue].map((r) => ({ ...r, Description: "Лук'янівська" }))
      : [],
  );
  for (const q of ["вул.  Лук’ян", "вулиця Лукʼян", "ВУЛ.Лук'ян"]) {
    assert.deepEqual(
      (await np.deliveryOptions("streets", q, city)).map((o) => o.ref),
      [street.Ref],
    );
  }
});
test("reversed street name fallback does not match a different first name", async (t) => {
  const np = directory(t, (_, p) =>
    p.FindByString === "Шевченка"
      ? [
          { ...street, Description: "Шевченка Тараса" },
          { ...avenue, Description: "Шевченка Івана" },
        ]
      : [],
  );
  assert.deepEqual(
    (await np.deliveryOptions("streets", "Тараса Шевченка", city)).map(
      (o) => o.ref,
    ),
    [street.Ref],
  );
  assert.equal(np.calls.length, 2);
});

test("a second city page adds only new exact matches and search stops there", async (t) => {
  const np = directory(t, (method, p) =>
    method === "getCities"
      ? Array.from({ length: 100 }, (_, i) => ({
          Ref: id(i + (p.Page === "2" ? 99 : 0)),
          Description:
            i === 1 && p.Page === "2" ? "Софіївка Друга" : "Софіївка",
        }))
      : [],
  );
  const options = await np.deliveryOptions("cities", "софіївка");
  assert.equal(np.calls.length, 2);
  assert.equal(options.length, 198);
  assert.equal(new Set(options.map((o) => o.ref)).size, 198);
});
