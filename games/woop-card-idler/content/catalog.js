// Unveraenderlicher Inhalt: Karten, Waehrungen, Realm, Packs, Balance.
// Kein DOM, kein Storage, keine Zeit. Alle Zahlen sind vorlaeufige Startparameter.
// Mengen sind Milli-Einheiten als BigInt (1000n = 1 Einheit). Effekte in Promille (250n = 25 Prozentpunkte).

function deepFreeze(o) {
  for (const v of Object.values(o)) {
    if (v && typeof v === "object" && !Object.isFrozen(v)) deepFreeze(v);
  }
  return Object.freeze(o);
}

export const SCHEMA_VERSION = 1;
export const CONTENT_VERSION = 1;

export const catalog = deepFreeze({
  contentVersion: CONTENT_VERSION,

  currencies: {
    pollen: { id: "pollen", name: "Blütenstaub" },
    dew: { id: "dew", name: "Tau" },
  },

  // effects: wirkt auf orthogonale Nachbarn, die die genannte Waehrung produzieren.
  cards: {
    bellbloom: {
      id: "bellbloom", name: "Glockenblüte", short: "Glocke", role: "Produzent",
      rarity: "häufig", produces: { pollen: 4000n }, consumes: {}, effects: [],
      text: "Erzeugt 4 Blütenstaub pro Sekunde.",
    },
    dewleaf: {
      id: "dewleaf", name: "Taublatt", short: "Taublatt", role: "Produzent",
      rarity: "häufig", produces: { dew: 2000n }, consumes: {}, effects: [],
      text: "Erzeugt 2 Tau pro Sekunde.",
    },
    sunfan: {
      id: "sunfan", name: "Sonnenfächer", short: "Fächer", role: "Synergie",
      rarity: "ungewöhnlich", produces: {}, consumes: {},
      effects: [{ currency: "pollen", permille: 250n }],
      text: "Gibt jedem Nachbarn, der Blütenstaub erzeugt, +25 Prozentpunkte.",
    },
    shadepetal: {
      id: "shadepetal", name: "Schattenkelch", short: "Schatten", role: "Produzent und Debuff",
      rarity: "ungewöhnlich", produces: { pollen: 8000n }, consumes: {},
      effects: [{ currency: "pollen", permille: -250n }],
      text: "Erzeugt 8 Blütenstaub. Jeder Nachbar, der Blütenstaub erzeugt, bekommt -25 Prozentpunkte.",
    },
    nectarflask: {
      id: "nectarflask", name: "Nektarkelch", short: "Nektar", role: "Konverter",
      rarity: "selten", produces: { pollen: 10000n }, consumes: { dew: 2000n }, effects: [],
      text: "Verbraucht 2 Tau pro Sekunde und erzeugt bei voller Versorgung 10 Blütenstaub. Bei Tau-Knappheit weniger.",
    },
    dewshield: {
      id: "dewshield", name: "Taukrone", short: "Taukrone", role: "Synergie",
      rarity: "selten", produces: {}, consumes: {},
      effects: [{ currency: "dew", permille: 500n }],
      text: "Gibt jedem Nachbarn, der Tau erzeugt, +50 Prozentpunkte.",
    },
  },

  realms: {
    garden: {
      id: "garden", name: "Startbeet", cells: 9, size: 3,
      currencies: ["pollen", "dew"], mainCurrency: "pollen",
      unlockedSlots: [0, 1, 2, 3, 4, 5, 6, 7, 8],
      start: {
        inventory: { bellbloom: 2, dewleaf: 1, sunfan: 1, shadepetal: 0, nectarflask: 0, dewshield: 0 },
        board: [null, null, null, null, "bellbloom", null, null, "dewleaf", null],
        balances: { pollen: 0n, dew: 0n },
      },
    },
  },

  // Definitionen fuer Gate C (Packs). In Gate B nicht benutzt.
  packs: {
    basic: {
      id: "basic", name: "Basispaket", draws: 3, cost: { pollen: 60000n },
      weights: { bellbloom: 50, dewleaf: 35, sunfan: 15 },
    },
    special: {
      id: "special", name: "Spezialpaket", draws: 4, cost: { pollen: 150000n, dew: 20000n },
      weights: { bellbloom: 25, dewleaf: 25, sunfan: 15, shadepetal: 12, nectarflask: 13, dewshield: 10 },
    },
  },

  balance: {
    offlineCapHoursStart: 8,
    offlineCapHoursMax: 24,
    maxLevel: 5,
    levelStepPermille: 250,
    fuseCostPerLevel: 2,      // Kosten L -> L+1 = 2 * L freie Kopien
    layoutSlots: 5,
    layoutNameMax: 24,
    maxPacksPerPurchase: 10,
    maxCopies: 9999,
    synergyMinPermille: 0n,
    synergyMaxPermille: 3000n,
    maxStepsPerSettle: 86400,
    autosaveSeconds: 15,
  },
});

export const SAVE_KEY = "wooptastic.gridcard.save";
