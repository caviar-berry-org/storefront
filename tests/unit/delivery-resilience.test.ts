import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { memoryFirestore } from "../helpers/firestore.ts";
import { serverModule } from "../helpers/server-module.ts";

const city = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const destination = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const address = {
  cityRef: city,
  branchRef: destination,
  delivery: "branch",
  address: "ignored",
};
const courier = {
  ...address,
  delivery: "courier",
  street: "Назва",
  streetRef: destination,
  house: "4",
};

process.env.NOVA_POSHTA_API_KEY = "test-only";

function harness() {
  const memory = memoryFirestore();
  const instance = () =>
    serverModule<typeof import("../../src/lib/server/delivery/nova-poshta.ts")>(
      "src/lib/server/delivery/nova-poshta.ts",
      {
        "next/cache": { unstable_cache: (fn: unknown) => fn },
        [resolve("src/lib/server/firestore.ts")]: {
          firebaseAdminDatabase: () => memory.db,
        },
      },
    );
  return { ...memory, instance };
}

function result(method: string, status = "Working") {
  const row =
    method === "getCities"
      ? { Ref: city, Description: "Київ" }
      : method === "getStreet"
        ? { Ref: destination, Description: "Назва", StreetsType: "вул." }
        : {
            Ref: destination,
            CityRef: city,
            Description: "Відділення",
            CategoryOfWarehouse: "Branch",
            TypeOfWarehouse: city,
            WarehouseStatus: status,
            DenyToSelect: "0",
          };
  return Response.json({ success: true, data: [row] });
}

test("a fresh selection survives a directory outage in another checkout instance", async (t) => {
  const h = harness();
  const lookup = h.instance(),
    checkout = h.instance();
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
    result(JSON.parse(String(init.body)).calledMethod),
  );
  await lookup.deliveryOptions("cities", "Ки");
  await lookup.deliveryOptions("branches", "", city);
  await lookup.deliveryOptions("streets", "На", city);
  const outage = t.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("mock", "TimeoutError");
  });
  assert.equal(
    (await checkout.resolveDelivery(address))?.destination,
    "Відділення",
  );
  assert.equal(
    (await checkout.resolveDelivery(courier))?.destination,
    "вул. Назва, 4",
  );
  assert.equal(outage.mock.callCount(), 0);
});

test("checkout refreshes only expired records and refuses an expired selection during an outage", async (t) => {
  const h = harness();
  const np = h.instance();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const calls: string[] = [];
  let unavailable = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const method = JSON.parse(String(init.body)).calledMethod;
      calls.push(method);
      if (unavailable) return new Response(null, { status: 503 });
      return result(method);
    },
  );
  assert.ok(await np.resolveDelivery(address));
  assert.deepEqual(calls, ["getCities", "getWarehouses"]);
  calls.length = 0;
  now += 600_000;
  unavailable = true;
  await assert.rejects(np.resolveDelivery(address), /http_503/);
  assert.deepEqual(calls, ["getWarehouses", "getWarehouses"]);
  calls.length = 0;
  unavailable = false;
  assert.ok(await np.resolveDelivery(address));
  assert.deepEqual(calls, ["getWarehouses"]);
  calls.length = 0;
  now += 86_400_000;
  assert.ok(await np.resolveDelivery(address));
  assert.deepEqual(calls, ["getCities", "getWarehouses"]);
});

test("a slower positive lookup cannot reopen a branch after a newer closure", async (t) => {
  const h = harness();
  const np = h.instance();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const delayed = Promise.withResolvers<Response>();
  let branchCalls = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const method = JSON.parse(String(init.body)).calledMethod;
      if (method === "getCities") return result(method);
      branchCalls++;
      if (branchCalls === 2) return delayed.promise;
      return result(method, branchCalls === 3 ? "Closed" : "Working");
    },
  );
  assert.ok(await np.resolveDelivery(address));
  now++;
  const older = np.deliveryOptions("branches", "one", city);
  now++;
  await np.deliveryOptions("branches", "two", city);
  delayed.resolve(result("getWarehouses"));
  await older;
  assert.equal(await np.resolveDelivery(address), null);
  assert.equal(
    await h.db.runTransaction((tx) =>
      np.resolveDelivery(address, tx as FirebaseFirestore.Transaction),
    ),
    null,
  );
  assert.equal(branchCalls, 3);
});

test("a single transient retry is shared by city and destination, and long Retry-After is respected", async (t) => {
  const h = harness();
  const np = h.instance();
  const calls: string[] = [];
  let scenario = "recover";
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const method = JSON.parse(String(init.body)).calledMethod;
      calls.push(method);
      if (scenario === "rate")
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "60" },
        });
      if (scenario === "auth") return new Response(null, { status: 401 });
      if (calls.length === 1)
        throw new DOMException("simulated", "TimeoutError");
      if (scenario === "twice" && method === "getWarehouses")
        throw new TypeError("offline");
      return result(method);
    },
  );
  assert.ok(await np.resolveDelivery(courier));
  assert.deepEqual(calls, ["getCities", "getCities", "getStreet"]);
  for (const [mode, expected, reason] of [
    ["twice", ["getCities", "getCities", "getWarehouses"], /network/],
    ["rate", ["getCities"], /http_429/],
    ["auth", ["getCities"], /http_401/],
  ] as const) {
    h.rows.clear();
    calls.length = 0;
    scenario = mode;
    await assert.rejects(np.resolveDelivery(address), reason);
    assert.deepEqual(calls, expected);
  }
});

test("a street selection is scoped to its city and user text cannot replace carrier labels", async (t) => {
  const h = harness();
  const np = h.instance();
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
    result(JSON.parse(String(init.body)).calledMethod),
  );
  await np.deliveryOptions("cities", "Ки");
  await np.deliveryOptions("streets", "На", city);
  assert.equal(
    (await np.resolveDelivery({ ...courier, street: "Untrusted" }))
      ?.destination,
    "вул. Назва, 4",
  );
  assert.equal(
    await np.resolveDelivery({ ...courier, cityRef: destination }),
    null,
  );
});

test("simultaneous cold courier checkouts share directory reads and keep separate house numbers", async (t) => {
  const np = harness().instance();
  const called: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const method = JSON.parse(String(init.body)).calledMethod;
      called.push(method);
      return result(method);
    },
  );
  const destinations = await Promise.all(
    ["1", "2"].map((house) => np.resolveDelivery({ ...courier, house })),
  );
  assert.deepEqual(
    destinations.map((item) => item?.destination),
    ["вул. Назва, 1", "вул. Назва, 2"],
  );
  assert.deepEqual(called, ["getCities", "getStreet"]);
});

test("an exact empty result takes precedence over an older search still in flight", async (t) => {
  const np = harness().instance();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const delayed = Promise.withResolvers<Response>();
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.calledMethod === "getCities") return result("getCities");
      if (body.methodProperties.Ref)
        return Response.json({ success: true, data: [] });
      return delayed.promise;
    },
  );
  const older = np.deliveryOptions("branches", "", city);
  now++;
  assert.equal(await np.resolveDelivery(address), null);
  delayed.resolve(result("getWarehouses"));
  await older;
  assert.equal(await np.resolveDelivery(address), null);
});

test("a directory read inside the order transaction preserves retryable storage status", async () => {
  const np = harness().instance();
  const tx = {
    getAll: async () => {
      throw Object.assign(new Error("internal storage details"), { code: 14 });
    },
  };
  await assert.rejects(np.resolveDelivery(address, tx as never), {
    method: "cache",
    reason: "storage",
    code: 14,
    message: "Nova Poshta: storage",
  });
});
