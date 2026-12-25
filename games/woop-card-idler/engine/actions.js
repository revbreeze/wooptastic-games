// Befehle: validierte, atomare Uebergaenge. Rein. Der Controller rechnet vor jedem
// Befehl die Zeit ab (offline.accountOnline) und uebernimmt das Ergebnis nur nach erfolgreichem Commit.
// Place, Move, Remove, Fuse, Layouts, Clear, Restore, BuyPack, Testbestand.

import {
  placeCard, moveCard, removeCard, diffTicks, fuseCard, layoutNameError, validateLayoutLoad, validateBoardRestore,
} from "./board.js";
import { computeStep, sustainedEstimate } from "./economy.js";

// ---------- Zufall: mulberry32, Zustand ist ein uint32 und wird persistiert ----------
export function nextRandom(state) {
  const a = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { state: a, value: (t ^ (t >>> 14)) >>> 0 };
}

export function pickWeighted(weights, value) {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.floor((value * total) / 4294967296);
  for (const [id, w] of entries) {
    if (r < w) return id;
    r -= w;
  }
  return entries[entries.length - 1][0];
}

// Normierte Chancen p_i = w_i / Summe(w), in Promille, Rest nach groesstem Rest (Summe immer 1000).
export function packChances(pack) {
  const entries = Object.entries(pack.weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  const rows = entries.map(([cardId, weight], i) => ({ cardId, weight, i, permille: Math.floor((weight * 1000) / total), rem: (weight * 1000) % total }));
  let left = 1000 - rows.reduce((s, r) => s + r.permille, 0);
  for (const r of rows.slice().sort((a, b) => (a.rem === b.rem ? a.i - b.i : b.rem - a.rem))) {
    if (left > 0) { r.permille += 1; left -= 1; }
  }
  return rows.map(({ cardId, weight, permille }) => ({ cardId, weight, permille }));
}

export function packTotalCost(pack, count) {
  const out = {};
  for (const [c, v] of Object.entries(pack.cost)) out[c] = v * BigInt(count);
  return out;
}

export function packAffordability(catalog, realmState, pack, count) {
  const total = packTotalCost(pack, count);
  const missing = {};
  for (const [c, v] of Object.entries(total)) {
    const have = realmState.balances[c] ?? 0n;
    if (have < v) missing[c] = v - have;
  }
  return { total, missing, ok: Object.keys(missing).length === 0 };
}

// ---------- Befehle ----------
function slotId(catalog, layouts) {
  for (let i = 1; i <= catalog.balance.layoutSlots; i++) {
    if (!layouts.some((l) => l.id === "slot" + i)) return "slot" + i;
  }
  return null;
}

export function applyCommand(catalog, state, cmd) {
  const realmId = cmd.realmId ?? state.activeRealmId;
  const realm = catalog.realms[realmId];
  const rs = state.realms[realmId];
  if (!realm || !rs) return { ok: false, error: "Unbekanntes Beet." };
  const next = structuredClone(state);
  const nrs = next.realms[realmId];
  const done = (result) => ({ ok: true, state: next, result });
  const board = (r) => { if (!r.ok) return { ok: false, error: r.error }; nrs.board = r.board; return done(); };

  switch (cmd.type) {
    case "place": return board(placeCard(catalog, realm, rs, cmd.cardId, cmd.cell));
    case "move": return board(moveCard(catalog, realm, rs, cmd.from, cmd.to));
    case "remove": return board(removeCard(catalog, realm, rs, cmd.cell));

    case "clearBoard": {
      if (rs.board.every((x) => x === null)) return { ok: false, error: "Das Beet ist schon leer." };
      nrs.board = rs.board.map(() => null); // alle Karten sind damit wieder frei, Vorlagen bleiben
      return done();
    }
    case "restoreBoard": {
      const v = validateBoardRestore(catalog, realm, rs, cmd.board);
      if (!v.ok) return { ok: false, error: "Rückgängig geht nicht mehr: " + v.errors.join(" ") };
      nrs.board = cmd.board.slice();
      return done();
    }

    case "fuse": {
      const r = fuseCard(catalog, rs, cmd.cardId, cmd.bulk === true);
      if (!r.ok) return { ok: false, error: r.error };
      nrs.inventory = r.inventory;
      nrs.levels = r.levels;
      return done({ steps: r.steps, level: r.levels[cmd.cardId] });
    }

    case "layoutSave": {
      const n = layoutNameError(catalog, rs.layouts, cmd.name);
      if (n.error) return { ok: false, error: n.error };
      const id = slotId(catalog, rs.layouts);
      if (!id) return { ok: false, error: "Alle " + catalog.balance.layoutSlots + " Plätze sind belegt. Überschreibe oder lösche eine Vorlage." };
      nrs.layouts = [...rs.layouts, { id, name: n.name, board: rs.board.slice() }];
      return done({ id });
    }
    case "layoutOverwrite": {
      const l = rs.layouts.find((x) => x.id === cmd.id);
      if (!l) return { ok: false, error: "Diese Vorlage gibt es nicht." };
      nrs.layouts = rs.layouts.map((x) => (x.id === cmd.id ? { ...x, board: rs.board.slice() } : x));
      return done();
    }
    case "layoutRename": {
      const l = rs.layouts.find((x) => x.id === cmd.id);
      if (!l) return { ok: false, error: "Diese Vorlage gibt es nicht." };
      const n = layoutNameError(catalog, rs.layouts, cmd.name, cmd.id);
      if (n.error) return { ok: false, error: n.error };
      nrs.layouts = rs.layouts.map((x) => (x.id === cmd.id ? { ...x, name: n.name } : x));
      return done();
    }
    case "layoutDelete": {
      if (!rs.layouts.some((x) => x.id === cmd.id)) return { ok: false, error: "Diese Vorlage gibt es nicht." };
      nrs.layouts = rs.layouts.filter((x) => x.id !== cmd.id);
      return done();
    }
    case "layoutLoad": {
      const l = rs.layouts.find((x) => x.id === cmd.id);
      if (!l) return { ok: false, error: "Diese Vorlage gibt es nicht." };
      const v = validateLayoutLoad(catalog, realm, rs, l.board);
      if (!v.ok) return { ok: false, error: "Die Vorlage „" + l.name + "“ lässt sich nicht laden.", errors: v.errors };
      nrs.board = l.board.slice();
      return done();
    }

    case "buyPack": {
      const pack = Object.prototype.hasOwnProperty.call(catalog.packs, cmd.packId) ? catalog.packs[cmd.packId] : null;
      if (!pack) return { ok: false, error: "Unbekanntes Paket." };
      const count = cmd.count;
      if (!Number.isInteger(count) || count < 1 || count > catalog.balance.maxPacksPerPurchase) {
        return { ok: false, error: "Du kannst 1 bis " + catalog.balance.maxPacksPerPurchase + " Pakete auf einmal kaufen." };
      }
      // erst Preis und Ergebniszahl pruefen, dann ziehen
      const aff = packAffordability(catalog, rs, pack, count);
      if (!aff.ok) return { ok: false, error: "Dafür reicht es noch nicht.", missing: aff.missing };
      let rng = state.rngState;
      const drawn = [];
      for (let i = 0; i < pack.draws * count; i++) {
        const r = nextRandom(rng);
        rng = r.state;
        drawn.push(pickWeighted(pack.weights, r.value));
      }
      const gained = {};
      for (const id of drawn) gained[id] = (gained[id] ?? 0) + 1;
      for (const [id, n] of Object.entries(gained)) {
        if ((rs.inventory[id] ?? 0) + n > catalog.balance.maxCopies) {
          return { ok: false, error: "Vom Typ " + catalog.cards[id].name + " kannst du höchstens " + catalog.balance.maxCopies + " Kopien besitzen." };
        }
      }
      for (const [c, v] of Object.entries(aff.total)) nrs.balances[c] = rs.balances[c] - v;
      for (const [id, n] of Object.entries(gained)) nrs.inventory[id] = (rs.inventory[id] ?? 0) + n;
      next.rngState = rng;
      return done({ packId: pack.id, count, drawn, gained, cost: aff.total });
    }

    case "grantTestStock": {
      // Nur Entwicklung und Tests: +4 Exemplare je Pflanze.
      for (const id of Object.keys(catalog.cards)) {
        nrs.inventory[id] = Math.min(catalog.balance.maxCopies, (rs.inventory[id] ?? 0) + 4);
      }
      next.settings.testStock = true;
      return done();
    }
    default: return { ok: false, error: "Unbekannter Befehl." };
  }
}

// Vorschau: naechster Tick exakt (mit aktuellem Bestand), dauerhafte Rate als Schaetzung.
export function previewCommand(catalog, state, cmd) {
  const realmId = cmd.realmId ?? state.activeRealmId;
  const applied = applyCommand(catalog, state, cmd);
  if (!applied.ok) return applied;
  const before = computeStep(catalog, realmId, state.realms[realmId]);
  const after = computeStep(catalog, realmId, applied.state.realms[realmId]);
  return {
    ok: true,
    board: applied.state.realms[realmId].board,
    result: applied.result,
    before,
    after,
    diff: diffTicks(catalog, before, after),
    estimate: {
      before: sustainedEstimate(catalog, realmId, state.realms[realmId]),
      after: sustainedEstimate(catalog, realmId, applied.state.realms[realmId]),
    },
  };
}
