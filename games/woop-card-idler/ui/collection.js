// Suche, Filter und Sortierung der Sammlung. Rein, ohne DOM.
// items: [{ id, name, short, role, rarity, yield (BigInt, Milli), ... }]

export const SORTS = {
  role: "Rolle",
  yield: "Ertrag",
  name: "Name",
};

const de = (a, b) => a.localeCompare(b, "de");
const byName = (a, b) => de(a.name, b.name);

export function filterAndSort(items, f = {}) {
  const q = (f.query ?? "").trim().toLocaleLowerCase("de");
  const out = items.filter((i) => {
    if (q && !i.name.toLocaleLowerCase("de").includes(q) && !i.short.toLocaleLowerCase("de").includes(q)) return false;
    if (f.role && i.role !== f.role) return false;
    if (f.rarity && i.rarity !== f.rarity) return false;
    return true;
  });
  const sort = f.sort ?? "role";
  const cmp = {
    name: byName,
    role: (a, b) => de(a.role, b.role) || byName(a, b),
    yield: (a, b) => (a.yield === b.yield ? byName(a, b) : a.yield > b.yield ? -1 : 1), // hoechster Ertrag zuerst
  }[sort] ?? byName;
  return out.slice().sort(cmp);
}

export function distinct(items, key) {
  return [...new Set(items.map((i) => i[key]))].sort(de);
}
