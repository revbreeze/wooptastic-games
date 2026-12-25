// Wirtschaft: ein deterministischer Ganzsekunden-Schritt fuer online und offline.
// Rein: kein DOM, kein Storage, keine Uhr. Rechnung in Milli-Einheiten (BigInt).
//
// Reihenfolge je Schritt:
//  1. Verbrauch wird nur aus dem Bestand zu Tickbeginn bezahlt (kein Ertrag desselben Ticks).
//  2. Reicht der Bestand nicht, wird proportional nach Bedarf verteilt, Rest nach
//     groesstem ganzzahligen Rest, bei Gleichstand nach kleinster Zell-ID.
//  3. Produktion = Basis * Typ-Level-Faktor * Synergiefaktor * Prestige-Faktor, EINE Abrundung.
//  4. Konverter-Output skaliert linear mit der zugeteilten Inputmenge (abgerundet).

import { edges } from "./board.js";

const PERMILLE_CUBE = 1_000_000_000n; // Level, Synergie, Prestige je Promille

export function levelFactor(catalog, level) {
  return 1000n + BigInt(catalog.balance.levelStepPermille) * BigInt(level - 1);
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function zeroByCurrency(catalog) {
  const o = {};
  for (const c of Object.keys(catalog.currencies)) o[c] = 0n;
  return o;
}

// Vorbereitung: alles, was sich ueber viele Sekunden nicht aendert (Kanten, Synergie, Level,
// Bedarf). Spart bei langen Abrechnungen die Wiederholung, rechnet aber exakt dasselbe.
export function prepareStep(catalog, realmId, rs, prestigePermille = 1000n) {
  const realm = catalog.realms[realmId];
  const board = rs.board;
  const bonus = board.map(() => ({}));
  for (const e of edges(catalog, board, realm.size)) {
    bonus[e.to][e.currency] = (bonus[e.to][e.currency] ?? 0n) + e.permille;
  }
  const cells = board.map((id, i) => {
    if (!id) return null;
    const card = catalog.cards[id];
    const lvl = levelFactor(catalog, rs.levels[id] ?? 1);
    const full = {};
    const factor = {};
    for (const [cur, base] of Object.entries(card.produces)) {
      const f = clamp(
        1000n + (bonus[i][cur] ?? 0n),
        catalog.balance.synergyMinPermille,
        catalog.balance.synergyMaxPermille,
      );
      factor[cur] = f;
      full[cur] = (base * lvl * f * prestigePermille) / PERMILLE_CUBE;
    }
    const need = { ...card.consumes };
    return { cardId: id, full, factor, need, fullList: Object.entries(full), needList: Object.entries(need) };
  });
  const currencyIds = Object.keys(catalog.currencies);
  const idx = {};
  const demand = {};
  for (const c of currencyIds) {
    idx[c] = [];
    demand[c] = 0n;
    cells.forEach((cell, i) => {
      const n = cell?.need[c] ?? 0n;
      if (n > 0n) { idx[c].push(i); demand[c] += n; }
    });
  }
  return { currencyIds, cells, idx, demand };
}

// Ein Ganzsekunden-Schritt. detail=true liefert zusaetzlich die Aufschluesselung je Zelle fuer die Anzeige.
export function applyStep(plan, balances, detail = false) {
  const { cells, currencyIds, idx, demand } = plan;
  const got = cells.map(() => 0n); // Slice 1: genau ein Input-Gut je Karte (Katalog-Test)
  for (const cur of currencyIds) {
    const ids = idx[cur];
    if (ids.length === 0) continue;
    const dem = demand[cur];
    const avail = balances[cur] ?? 0n;
    if (avail >= dem) {
      for (const i of ids) got[i] = cells[i].need[cur];
    } else {
      const parts = ids.map((i) => ({ i, q: (cells[i].need[cur] * avail) / dem, r: (cells[i].need[cur] * avail) % dem }));
      let left = avail - parts.reduce((sum, p) => sum + p.q, 0n);
      const order = parts.slice().sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1));
      for (const p of order) {
        if (left > 0n) { p.q += 1n; left -= 1n; }
      }
      for (const p of parts) got[p.i] = p.q;
    }
  }

  const produced = {};
  const consumed = {};
  for (const c of currencyIds) { produced[c] = 0n; consumed[c] = 0n; }
  let throttled = false;
  const out = detail ? cells.map(() => null) : null;
  cells.forEach((cell, i) => {
    if (!cell) return;
    const cp = {};
    const cc = {};
    let supply = null;
    if (cell.needList.length > 0) {
      const [cur, need] = cell.needList[0];
      const g = got[i];
      cc[cur] = g;
      consumed[cur] += g;
      supply = { got: g, need };
      if (g < need) throttled = true;
      for (const [pc, amount] of cell.fullList) { const v = (amount * g) / need; cp[pc] = v; produced[pc] += v; }
    } else {
      for (const [pc, amount] of cell.fullList) { cp[pc] = amount; produced[pc] += amount; }
    }
    if (detail) out[i] = { cardId: cell.cardId, full: cell.full, factor: cell.factor, need: cell.need, produced: cp, consumed: cc, supply };
  });

  const next = {};
  const net = {};
  for (const cur of currencyIds) {
    net[cur] = produced[cur] - consumed[cur];
    next[cur] = (balances[cur] ?? 0n) + net[cur];
  }
  return { balances: next, produced, consumed, net, cells: out, throttled };
}

// rs: { board, levels, balances }. Liefert Ergebnis fuer genau eine Sekunde.
export function computeStep(catalog, realmId, rs, prestigePermille = 1000n) {
  return applyStep(prepareStep(catalog, realmId, rs, prestigePermille), rs.balances, true);
}

// n Ganzsekunden hintereinander. Keine Abkuerzung ueber konstante Raten:
// online und offline laufen durch denselben Schritt.
export function runSteps(catalog, realmId, rs, n, prestigePermille = 1000n) {
  const plan = prepareStep(catalog, realmId, rs, prestigePermille);
  let balances = { ...rs.balances };
  const produced = zeroByCurrency(catalog);
  const consumed = zeroByCurrency(catalog);
  let throttledSteps = 0;
  for (let s = 0; s < n; s++) {
    const r = applyStep(plan, balances, false);
    balances = r.balances;
    for (const c of plan.currencyIds) { produced[c] += r.produced[c]; consumed[c] += r.consumed[c]; }
    if (r.throttled) throttledSteps++;
  }
  return { balances, produced, consumed, throttledSteps, steps: n };
}

// Schaetzung der dauerhaften Rate bei knappem Input: Bestand = eine Sekunde Zufluss.
// Ausdruecklich eine Schaetzung, keine exakte Vorhersage.
export function sustainedEstimate(catalog, realmId, rs, prestigePermille = 1000n) {
  const free = computeStep(catalog, realmId, { ...rs, balances: hugeBalances(catalog) }, prestigePermille);
  const supply = {};
  for (const c of Object.keys(catalog.currencies)) {
    // Zufluss aus Nicht-Konvertern dieser Waehrung
    supply[c] = free.cells.reduce((s, cell) => (cell && !cell.supply ? s + (cell.produced[c] ?? 0n) : s), 0n);
  }
  const est = computeStep(catalog, realmId, { ...rs, balances: supply }, prestigePermille);
  return { net: est.net, throttled: est.throttled };
}

function hugeBalances(catalog) {
  const o = {};
  for (const c of Object.keys(catalog.currencies)) o[c] = 10n ** 30n;
  return o;
}
