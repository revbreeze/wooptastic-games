// Speichern: Schema, strenge Validierung, Commit, Export/Import. Kein DOM.
// BigInt-Werte werden als Dezimalstrings gespeichert.

import { SCHEMA_VERSION, CONTENT_VERSION, SAVE_KEY } from "../content/catalog.js";

export const MAX_IMPORT_CHARS = 200_000;
const DEC = /^\d{1,30}$/;
const SDEC = /^-?\d{1,30}$/;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

class SaveError extends Error {}
const bad = (path) => { throw new SaveError(path); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const int = (v, lo, hi, path) => { if (!Number.isSafeInteger(v) || v < lo || v > hi) bad(path); return v; };
const dec = (v, path, re = DEC) => { if (typeof v !== "string" || !re.test(v)) bad(path); return BigInt(v); };

export function createInitialState(catalog, nowUtcMs, seed = 1) {
  const seed32 = seed >>> 0;
  const realms = {};
  for (const [id, def] of Object.entries(catalog.realms)) {
    realms[id] = {
      balances: { ...def.start.balances },
      inventory: { ...def.start.inventory },
      levels: Object.fromEntries(Object.keys(catalog.cards).map((c) => [c, 1])),
      board: def.start.board.slice(),
      unlockedSlots: def.unlockedSlots.slice(),
      layouts: [],
      lifetimeProduced: 0n,
      claimedPrestige: 0n,
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    contentVersion: CONTENT_VERSION,
    revision: 0,
    savedAtUtcMs: nowUtcMs,
    lastAccountedUtcMs: nowUtcMs,
    remainderMs: 0,
    rngSeed: seed32,
    rngState: seed32,
    realms,
    unlockedRealms: ["garden"],
    activeRealmId: "garden",
    prestige: { balance: 0n, earned: 0n, upgrades: [], dropToggles: {}, capHours: catalog.balance.offlineCapHoursStart },
    settings: { reducedMotion: false, testStock: false },
    lastOfflineReport: null,
  };
}

export function serialize(state) {
  return JSON.stringify(state, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

function validBoard(catalog, realm, board, path) {
  if (!Array.isArray(board) || board.length !== realm.cells) bad(path);
  for (const id of board) {
    if (id !== null && !(typeof id === "string" && own(catalog.cards, id))) bad(path);
  }
  return board.slice();
}

function validateReport(catalog, r) {
  if (r === null) return null;
  if (!isObj(r)) bad("lastOfflineReport");
  const deltas = {};
  if (!isObj(r.deltas)) bad("lastOfflineReport.deltas");
  for (const [rid, cur] of Object.entries(r.deltas)) {
    if (!own(catalog.realms, rid) || !isObj(cur)) bad("lastOfflineReport.deltas");
    deltas[rid] = {};
    for (const [c, v] of Object.entries(cur)) {
      if (!own(catalog.currencies, c)) bad("lastOfflineReport.deltas");
      deltas[rid][c] = dec(v, "lastOfflineReport.deltas", SDEC);
    }
  }
  if (typeof r.id !== "string" || r.id.length > 80) bad("lastOfflineReport.id");
  return {
    id: r.id,
    elapsedMs: int(r.elapsedMs, 0, 1e13, "report.elapsedMs"),
    creditedMs: int(r.creditedMs, 0, 1e13, "report.creditedMs"),
    capMs: int(r.capMs, 0, 1e13, "report.capMs"),
    capped: r.capped === true,
    clockWentBack: r.clockWentBack === true,
    throttled: r.throttled === true,
    deltas,
  };
}

// Wirft SaveError bei jedem Fehler. Unbekannte IDs, falsche Typen und Zaehlfehler werden abgelehnt.
function validate(catalog, d) {
  if (!isObj(d)) bad("root");
  if (d.contentVersion !== CONTENT_VERSION) bad("contentVersion");
  const realms = {};
  if (!isObj(d.realms)) bad("realms");
  for (const [rid, rs] of Object.entries(d.realms)) {
    if (!own(catalog.realms, rid) || !isObj(rs)) bad("realms." + rid);
    const realm = catalog.realms[rid];
    const balances = {};
    if (!isObj(rs.balances)) bad("balances");
    for (const c of realm.currencies) balances[c] = dec(rs.balances[c], "balances." + c);
    for (const k of Object.keys(rs.balances)) if (!realm.currencies.includes(k)) bad("balances." + k);
    const inventory = {};
    const levels = {};
    if (!isObj(rs.inventory) || !isObj(rs.levels)) bad("inventory");
    for (const k of Object.keys(rs.inventory)) if (!own(catalog.cards, k)) bad("inventory." + k);
    for (const k of Object.keys(rs.levels)) if (!own(catalog.cards, k)) bad("levels." + k);
    for (const id of Object.keys(catalog.cards)) {
      inventory[id] = int(rs.inventory[id] ?? 0, 0, 9999, "inventory." + id);
      levels[id] = int(rs.levels[id] ?? 1, 1, catalog.balance.maxLevel, "levels." + id);
    }
    const board = validBoard(catalog, realm, rs.board, "board");
    const placed = {};
    for (const id of board) if (id) placed[id] = (placed[id] ?? 0) + 1;
    for (const [id, n] of Object.entries(placed)) if (n > inventory[id]) bad("board.copies." + id);
    if (!Array.isArray(rs.unlockedSlots)) bad("unlockedSlots");
    const slots = rs.unlockedSlots.map((s) => int(s, 0, realm.cells - 1, "unlockedSlots"));
    if (new Set(slots).size !== slots.length) bad("unlockedSlots");
    board.forEach((id, i) => { if (id && !slots.includes(i)) bad("board.locked"); });
    if (!Array.isArray(rs.layouts) || rs.layouts.length > 5) bad("layouts");
    const layouts = rs.layouts.map((l) => {
      if (!isObj(l) || typeof l.id !== "string" || l.id.length > 40 || typeof l.name !== "string" || l.name.length > 40) bad("layouts");
      return { id: l.id, name: l.name, board: validBoard(catalog, realm, l.board, "layouts.board") };
    });
    realms[rid] = {
      balances, inventory, levels, board, unlockedSlots: slots, layouts,
      lifetimeProduced: dec(rs.lifetimeProduced, "lifetimeProduced"),
      claimedPrestige: dec(rs.claimedPrestige, "claimedPrestige"),
    };
  }
  if (!Array.isArray(d.unlockedRealms) || d.unlockedRealms.length === 0) bad("unlockedRealms");
  for (const rid of d.unlockedRealms) if (!own(realms, rid)) bad("unlockedRealms");
  if (typeof d.activeRealmId !== "string" || !d.unlockedRealms.includes(d.activeRealmId)) bad("activeRealmId");
  if (!isObj(d.prestige) || !isObj(d.settings)) bad("prestige");
  const capHours = int(d.prestige.capHours, catalog.balance.offlineCapHoursStart, catalog.balance.offlineCapHoursMax, "capHours");
  return {
    schemaVersion: SCHEMA_VERSION,
    contentVersion: CONTENT_VERSION,
    revision: int(d.revision, 0, Number.MAX_SAFE_INTEGER, "revision"),
    savedAtUtcMs: int(d.savedAtUtcMs, 0, 1e14, "savedAtUtcMs"),
    lastAccountedUtcMs: int(d.lastAccountedUtcMs, 0, 1e14, "lastAccountedUtcMs"),
    remainderMs: int(d.remainderMs, 0, 999, "remainderMs"),
    rngSeed: int(d.rngSeed ?? d.rngState, 0, 4294967295, "rngSeed"),
    rngState: int(d.rngState, 0, 4294967295, "rngState"),
    realms,
    unlockedRealms: d.unlockedRealms.slice(),
    activeRealmId: d.activeRealmId,
    prestige: {
      balance: dec(d.prestige.balance, "prestige.balance"),
      earned: dec(d.prestige.earned, "prestige.earned"),
      upgrades: [], dropToggles: {}, capHours,
    },
    settings: { reducedMotion: d.settings.reducedMotion === true, testStock: d.settings.testStock === true },
    lastOfflineReport: validateReport(catalog, d.lastOfflineReport ?? null),
  };
}

// -> { ok:true, state } | { ok:false, blocked?:true, error }
export function parseSave(catalog, text) {
  if (typeof text !== "string" || text.length === 0) return { ok: false, error: "Leerer Text." };
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, error: "Der Text ist zu groß für einen Spielstand." };
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: "Kein gültiges JSON." }; }
  if (isObj(data) && Number.isSafeInteger(data.schemaVersion) && data.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, blocked: true, error: "Dieser Spielstand stammt aus einer neueren Version und wird nicht überschrieben." };
  }
  if (!isObj(data) || data.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: "Unbekanntes Spielstand-Format." };
  try {
    return { ok: true, state: validate(catalog, data) };
  } catch (e) {
    if (e instanceof SaveError) return { ok: false, error: "Ungültiger Spielstand (Feld: " + e.message + ")." };
    throw e;
  }
}

export function loadSave(catalog, storage) {
  let raw;
  try { raw = storage.getItem(SAVE_KEY); } catch { return { ok: false, storageError: true, error: "Speicher nicht lesbar." }; }
  if (raw === null || raw === undefined) return { ok: true, empty: true };
  const r = parseSave(catalog, raw);
  return r.ok ? r : { ...r, raw };
}

// Ein JSON-Snapshot. Erst nach erfolgreichem setItem wird das Ergebnis zurueckgegeben.
export function commit(storage, state, nowUtcMs) {
  const next = { ...state, revision: state.revision + 1, savedAtUtcMs: nowUtcMs };
  try {
    storage.setItem(SAVE_KEY, serialize(next));
  } catch {
    return { ok: false, error: "Speichern nicht möglich. Bitte Export nutzen." };
  }
  return { ok: true, state: next };
}

// Import ohne Extra-Ertrag: Zeitbasis auf jetzt, Rest-ms bleibt, Revision laeuft weiter.
export function adoptImport(imported, currentRevision, nowUtcMs) {
  return {
    ...imported,
    lastAccountedUtcMs: nowUtcMs,
    savedAtUtcMs: nowUtcMs,
    revision: Math.max(imported.revision, currentRevision),
    lastOfflineReport: null,
  };
}
