export const unknownPlace = "Не визначено";

const oblasts = [
  ["Вінницька", "Vinnytsia"],
  ["Волинська", "Volyn"],
  ["Дніпропетровська", "Dnipropetrovsk"],
  ["Донецька", "Donetsk"],
  ["Житомирська", "Zhytomyr"],
  ["Закарпатська", "Zakarpattia", "Transcarpathian"],
  ["Запорізька", "Zaporizhzhia", "Zaporizhia"],
  ["Івано-Франківська", "Ivano-Frankivsk"],
  ["Київська", "Kyiv Oblast", "Kyivska"],
  ["Кіровоградська", "Kirovohrad"],
  ["Луганська", "Luhansk"],
  ["Львівська", "Lviv"],
  ["Миколаївська", "Mykolaiv"],
  ["Одеська", "Odesa", "Odessa"],
  ["Полтавська", "Poltava"],
  ["Рівненська", "Rivne"],
  ["Сумська", "Sumy"],
  ["Тернопільська", "Ternopil"],
  ["Харківська", "Kharkiv"],
  ["Херсонська", "Kherson"],
  ["Хмельницька", "Khmelnytskyi", "Khmelnytsky"],
  ["Черкаська", "Cherkasy"],
  ["Чернівецька", "Chernivtsi"],
  ["Чернігівська", "Chernihiv"],
  ["м. Київ", "Kyiv", "Kyiv City", "Київ"],
  ["м. Севастополь", "Sevastopol", "Севастополь"],
  [
    "АР Крим",
    "Crimea",
    "Autonomous Republic of Crimea",
    "Автономна Республіка Крим",
  ],
] satisfies [string, ...string[]][];

const regions = new Map<string, string>();
for (const [label, ...names] of oblasts) {
  for (const name of [label, ...names]) regions.set(name.toLowerCase(), label);
}

export function regionLabel(value: string) {
  const key = value.trim().toLowerCase();
  if (!key || key.startsWith("(")) return unknownPlace;
  if (/^kyiv (region|oblast)$/.test(key)) return "Київська";
  return (
    regions.get(key) ??
    regions.get(key.replace(/ (oblast|region|область)$/, "")) ??
    value.trim()
  );
}

export type GeoRow = {
  name: string;
  views: number | null;
  orders?: number | null;
};

export function rankLocations(
  views: Map<string, number> | null,
  orders?: Map<string, number> | null,
  limited = false,
): GeoRow[] {
  const names = new Set([...(views?.keys() ?? []), ...(orders?.keys() ?? [])]);
  return [...names]
    .map((name) => ({
      name,
      views: views?.get(name) ?? (views && !limited ? 0 : null),
      ...(orders !== undefined && {
        orders: orders ? (orders.get(name) ?? 0) : null,
      }),
    }))
    .sort(
      (a, b) =>
        Number(a.name === unknownPlace) - Number(b.name === unknownPlace) ||
        (b.views ?? 0) - (a.views ?? 0) ||
        (b.orders ?? 0) - (a.orders ?? 0) ||
        a.name.localeCompare(b.name, "uk"),
    );
}
