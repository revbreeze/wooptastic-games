// Controller: einziger Writer. Rechnet vor jedem Zustandswechsel die Zeit ab,
// committet als ein Snapshot und rendert erst danach. Timer sind nur Scheduler, nie Zeitquelle.

import { catalog, SAVE_KEY } from "../content/catalog.js";
import { computeStep, levelFactor } from "../engine/economy.js";
import { placedCounts, fuseInfo, fuseCard } from "../engine/board.js";
import { applyCommand, previewCommand, packChances, packAffordability, packTotalCost } from "../engine/actions.js";
import { accountOnline, settleOffline, settleOfflineAsync } from "../engine/offline.js";
import { createInitialState, serialize, parseSave, loadSave, commit, adoptImport } from "../storage/save.js";
import { createView } from "../ui/view.js";
import { fmt, fmtSigned } from "../ui/format.js";
import { filterAndSort, distinct } from "../ui/collection.js";
import { attachGamepad } from "./gamepad.js";

const STALL_MS = 5000;
const $ = (id) => document.getElementById(id);

let state;
let storage = null;
let storageOk = true;
let readOnly = false;
let saveBlocked = false;
let selection = null; // {kind:"inv",cardId} | {kind:"cell",index}
let target = null;
let hover = null;
let message = "";
let pendingImport = null;
let layoutErrors = [];
let layoutErrorTitle = "";
let confirmAsk = null; // {kind:"delete"|"overwrite", id}
let undo = null;       // letzte Grid-Aenderung, nur im Speicher: {realmId, board}
const packCounts = {};
const TABS = ["bed", "collection", "shop", "settings"];
let activeTab = "bed";
let filters = { query: "", role: "", rarity: "", sort: "role" };
let gamepadName = "";
let dragActive = false; // waehrend des Ziehens wird nichts neu gezeichnet
let settling = false;   // lange Abrechnung laeuft in Bloecken, Eingaben warten

function newSeed() {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; } catch { return (Date.now() >>> 0) || 1; }
}
let lastPerf = performance.now();
let lastWall = Date.now();
let lastSig = "";
let view;

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

function getStorage() {
  try {
    const s = window.localStorage;
    s.setItem("wooptastic.probe", "1");
    s.removeItem("wooptastic.probe");
    return s;
  } catch {
    storageOk = false;
    return memoryStorage();
  }
}

function acquireWriterLock() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    navigator.locks.request("wooptastic.gridcard.writer", { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(false); return; }
      resolve(true);
      return new Promise(() => {}); // Sperre halten, bis der Tab schliesst
    });
  });
}

// ---------- Zeitabrechnung und Commit ----------

function maybeReport(report) {
  if (report && (report.creditedMs >= 60000 || report.clockWentBack)) {
    pendingReport = report;
  }
}
let pendingReport = null;

function accountNow() {
  const p = performance.now();
  const now = Date.now();
  const dt = Math.max(0, p - lastPerf);
  const wallDt = now - lastWall;
  lastPerf = p;
  lastWall = now;
  if (dt > STALL_MS || wallDt - dt > STALL_MS) {
    // Timer stand still (Schlaf, Haltepunkt, Hintergrund): ueber die Offline-Berechnung mit Cap
    const r = settleOffline(catalog, state, now);
    state = r.state;
    maybeReport(r.report);
  } else {
    state = accountOnline(catalog, state, dt, now).state;
  }
}

function stalled() {
  const dt = Math.max(0, performance.now() - lastPerf);
  const wallDt = Date.now() - lastWall;
  return dt > STALL_MS || wallDt - dt > STALL_MS;
}

// Lange Abwesenheit: Abrechnung in Bloecken mit Pausen, damit die Seite nicht einfriert.
// Waehrenddessen wird nichts am Zustand geaendert und nichts neu gezeichnet.
async function settleAsync() {
  if (settling || readOnly) return;
  settling = true;
  const t0 = performance.now();
  const now = Date.now();
  const say = (t) => { const el = $("message"); if (el) el.textContent = t; };
  say("Abwesenheit wird abgerechnet …");
  try {
    const r = await settleOfflineAsync(catalog, state, now, { onProgress: (p) => say("Abwesenheit wird abgerechnet: " + Math.round(p * 100) + " %") });
    state = r.state;
    maybeReport(r.report);
    lastPerf = performance.now();
    lastWall = Date.now();
    const c = commitState(state);
    if (c.ok) state = c.state;
    message = "Abgerechnet in " + Math.round(performance.now() - t0) + " ms.";
  } finally {
    settling = false;
  }
  render();
}

function commitState(next) {
  if (readOnly) return { ok: false, error: "Nur Lesen in diesem Tab." };
  if (saveBlocked) return { ok: true, state: next }; // nur im Arbeitsspeicher, nichts ueberschreiben
  const r = commit(storage, next, Date.now());
  if (!r.ok) { storageOk = false; return r; }
  storageOk = true;
  return r;
}

function flush() {
  if (readOnly) return;
  accountNow();
  const r = commitState(state);
  if (r.ok) state = r.state;
}

// ---------- Modell fuer die Anzeige ----------

function model() {
  const rid = state.activeRealmId;
  const realm = catalog.realms[rid];
  const rs = state.realms[rid];
  const tick = computeStep(catalog, rid, rs);
  const currencies = realm.currencies.map((id) => catalog.currencies[id]);
  const currencyNames = Object.fromEntries(Object.values(catalog.currencies).map((c) => [c.id, c.name]));
  const packs = Object.values(catalog.packs).map((p) => {
    const count = packCounts[p.id] ?? 1;
    return {
      id: p.id, name: p.name, draws: p.draws, count,
      costText: costText(p.cost), chances: packChances(p),
    };
  });
  const afford = {};
  for (const p of Object.values(catalog.packs)) {
    const a = packAffordability(catalog, rs, p, packCounts[p.id] ?? 1);
    afford[p.id] = { ok: a.ok, totalText: costText(a.total), missingText: costText(a.missing) };
  }
  const m = {
    packs, afford, maxPacks: catalog.balance.maxPacksPerPurchase,
    layouts: rs.layouts, layoutMax: catalog.balance.layoutSlots, layoutErrors, layoutErrorTitle, confirm: confirmAsk,
    canUndo: undo !== null && undo.realmId === rid, fuse: null,
    currencies, currencyNames, cards: catalog.cards, cells: realm.cells, unlockedSlots: rs.unlockedSlots,
    board: rs.board, inventory: rs.inventory, levels: rs.levels, placed: placedCounts(rs.board),
    balances: rs.balances, net: tick.net, throttled: tick.throttled, tickCells: tick.cells,
    selection, target, preview: null, canConfirm: false, confirmLabel: "", inspectCard: null,
    message, reducedMotion: state.settings.reducedMotion, testStock: state.settings.testStock,
    readOnly, saveBlocked, storageError: !storageOk, lastReport: state.lastOfflineReport,
    activeTab, filters, gamepad: gamepadName,
    roles: distinct(Object.values(catalog.cards), "role"), rarities: ["häufig", "ungewöhnlich", "selten"],
    collectionTotal: Object.keys(catalog.cards).length,
  };
  const items = Object.values(catalog.cards).map((c) => {
    const placedN = m.placed[c.id] ?? 0;
    const lvl = rs.levels[c.id] ?? 1;
    const lf = levelFactor(catalog, lvl);
    const parts = Object.entries(c.produces).map(([cur, v]) => ({ cur, v: (v * lf) / 1000n }));
    return {
      id: c.id, name: c.name, short: c.short, role: c.role, rarity: c.rarity, level: lvl,
      yield: parts.reduce((a, x) => a + x.v, 0n),
      yieldText: parts.length ? parts.map((x) => fmt(x.v) + " " + catalog.currencies[x.cur].name).join(" und ") + " pro Sekunde" : "kein eigener Ertrag (wirkt auf Nachbarn)",
      free: (rs.inventory[c.id] ?? 0) - placedN, placed: placedN,
    };
  });
  m.collection = filterAndSort(items, filters);
  if (selection?.kind === "inv") m.inspectCard = selection.cardId;
  else if (selection?.kind === "cell") m.inspectCard = rs.board[selection.index];
  if (m.inspectCard) {
    const info = fuseInfo(catalog, rs, m.inspectCard);
    const fz = { info, preview: null, bulk: null };
    if (info.ok) {
      fz.preview = previewCommand(catalog, state, { type: "fuse", cardId: m.inspectCard });
      const b = fuseCard(catalog, rs, m.inspectCard, true);
      fz.bulk = b.ok ? { steps: b.steps } : null;
    }
    m.fuse = fz;
  }
  const pc = selection ? (target ?? hover) : null;
  if (pc !== null && pc !== undefined) {
    const cmd = commandFor(pc);
    if (cmd) {
      const p = previewCommand(catalog, state, cmd);
      if (p.ok) {
        const cid = cmd.type === "place" ? cmd.cardId : rs.board[cmd.from];
        const other = rs.board[pc];
        p.title = cmd.type === "place"
          ? catalog.cards[cid].name + " auf Feld " + (pc + 1) + (other ? " (ersetzt " + catalog.cards[other].name + ")" : "")
          : catalog.cards[cid].name + " von Feld " + (cmd.from + 1) + " nach Feld " + (pc + 1) + (other ? " (tauscht mit " + catalog.cards[other].name + ")" : "");
      }
      m.preview = p;
      m.canConfirm = p.ok && target !== null && !readOnly;
      m.confirmLabel = cmd.type === "place" ? "Hier platzieren" : "Hierher bewegen";
    }
  }
  return m;
}

function costText(map) {
  const parts = Object.entries(map).filter(([, v]) => v > 0n).map(([c, v]) => fmt(v, 0) + " " + catalog.currencies[c].name);
  return parts.length ? parts.join(" und ") : "nichts";
}

function commandFor(i) {
  if (!selection) return null;
  if (selection.kind === "inv") return { type: "place", cardId: selection.cardId, cell: i };
  if (selection.index !== i) return { type: "move", from: selection.index, to: i };
  return null;
}

function statusSig(m) {
  const t = m.tickCells.map((c) => (c ? [c.cardId, ...Object.values(c.produced), ...Object.values(c.consumed)].join(":") : "-")).join("|");
  const p = m.preview?.ok ? Object.values(m.preview.diff.net).map((n) => n.before + "/" + n.after).join(",") + m.preview.after.throttled : "";
  return t + "#" + p + "#" + m.board.join(",");
}

function render(opts) {
  if (dragActive) return;
  const m = model();
  lastSig = statusSig(m);
  view.render(m, opts);
  if (pendingReport) {
    const r = pendingReport;
    pendingReport = null;
    view.showReport(r, catalog);
  }
}

// ---------- Aktionen ----------

function act(cmd, okText, opts = {}) {
  if (settling) { message = "Die Abwesenheit wird gerade abgerechnet. Einen Moment bitte."; render(); return { ok: false }; }
  if (readOnly) { message = "Nur Lesen in diesem Tab."; render(); return { ok: false }; }
  accountNow(); // Abrechnung vor jedem Zustandswechsel
  const prevBoard = state.realms[state.activeRealmId].board.slice();
  const res = applyCommand(catalog, state, cmd);
  if (!res.ok) {
    message = res.error;
    layoutErrors = res.errors ?? [];
    layoutErrorTitle = res.errors ? res.error : "";
    render();
    return { ok: false, error: res.error };
  }
  const c = commitState(res.state);
  if (!c.ok) { message = c.error; render(); return { ok: false, error: c.error }; }
  state = c.state;
  layoutErrors = []; layoutErrorTitle = ""; confirmAsk = null;
  if (opts.undo) undo = { realmId: state.activeRealmId, board: prevBoard };
  message = okText(state, res.result);
  return { ok: true, result: res.result };
}

function netText(s) {
  const rs = s.realms[s.activeRealmId];
  const t = computeStep(catalog, s.activeRealmId, rs);
  return Object.values(catalog.currencies).map((c) => c.name + " " + fmtSigned(t.net[c.id])).join(", ") + " pro Sekunde (nächster Tick).";
}

const handlers = {
  onTab(name) {
    if (!TABS.includes(name) || name === activeTab) return;
    if (selection && name === "settings") { selection = null; target = null; hover = null; }
    activeTab = name;
    render();
  },
  onGoBed() { activeTab = "bed"; message = selection ? "Wähle jetzt ein Feld auf dem Beet." : message; render(); },
  onFilter(f) { filters = { query: String(f.query ?? "").slice(0, 40), role: f.role ?? "", rarity: f.rarity ?? "", sort: f.sort ?? "role" }; render(); },

  // Ziehen (Pointer Events). Waehrend des Ziehens kein Neuzeichnen, nur die Vorschau im Inspector.
  cardAt: (i) => state.realms[state.activeRealmId].board[i],
  onDragStart(source) {
    if (readOnly || settling) return;
    dragActive = true;
    selection = source.kind === "inv" ? { kind: "inv", cardId: source.cardId } : { kind: "cell", index: source.index };
    target = null; hover = null;
    message = "Ziehe auf ein Feld und lass los. Escape bricht ab.";
  },
  onDragOver(i) {
    if (i === null) { hover = null; view.renderInspector(model()); return { ok: false, text: "" }; }
    const cmd = commandFor(i);
    hover = i;
    if (!cmd) { view.renderInspector(model()); return { ok: false, text: "dieselbe Stelle" }; }
    const p = previewCommand(catalog, state, cmd);
    view.renderInspector(model());
    if (!p.ok) return { ok: false, text: p.error ?? "nicht möglich" };
    const parts = Object.entries(p.diff.net).map(([c, n]) => catalog.currencies[c].name + " " + fmtSigned(n.after - n.before));
    const other = state.realms[state.activeRealmId].board[i];
    return { ok: true, text: parts.join(", ") + " pro Sekunde" + (other ? (cmd.type === "place" ? " (ersetzt)" : " (tauscht)") : "") };
  },
  onDrop(source, i) {
    dragActive = false;
    selection = source.kind === "inv" ? { kind: "inv", cardId: source.cardId } : { kind: "cell", index: source.index };
    target = i;
    handlers.onConfirm();
  },
  onDragCancel(reason) {
    dragActive = false;
    selection = null; target = null; hover = null;
    message = reason ? "Nicht abgelegt: " + reason : "Abgebrochen.";
    render();
  },

  onPick(cardId) {
    if (selection?.kind === "inv" && selection.cardId === cardId) { selection = null; target = null; message = "Auswahl aufgehoben."; }
    else { selection = { kind: "inv", cardId }; target = null; message = catalog.cards[cardId].name + " gewählt. Wähle jetzt ein Feld."; }
    hover = null;
    render();
  },
  onCell(i) {
    const board = state.realms[state.activeRealmId].board;
    if (!selection) {
      if (board[i]) { selection = { kind: "cell", index: i }; target = null; message = catalog.cards[board[i]].name + " auf Feld " + (i + 1) + " gewählt. Wähle ein Zielfeld oder lege sie zurück."; }
      else message = "Dieses Feld ist leer. Wähle zuerst eine Karte in der Sammlung.";
      render({ focusCell: i });
      return;
    }
    if (selection.kind === "cell" && selection.index === i) { selection = null; target = null; message = "Auswahl aufgehoben."; render({ focusCell: i }); return; }
    if (target === i) { handlers.onConfirm(); return; }
    target = i;
    message = "Ziel: Feld " + (i + 1) + ". Lies die Vorschau, dann bestätigen oder dasselbe Feld noch einmal wählen.";
    render({ focusCell: i });
  },
  onHover(i) {
    if (!selection || target !== null) return;
    hover = i;
    view.renderInspector(model());
  },
  onConfirm() {
    if (!selection || target === null) return;
    const i = target;
    const cmd = commandFor(i);
    if (!cmd) return;
    const name = catalog.cards[cmd.type === "place" ? cmd.cardId : state.realms[state.activeRealmId].board[cmd.from]].name;
    const r = act(cmd, (s) => name + (cmd.type === "place" ? " auf Feld " : " nach Feld ") + (i + 1) + (cmd.type === "place" ? " gelegt. " : " bewegt. ") + netText(s), { undo: true });
    if (r.ok) { selection = null; target = null; hover = null; }
    render({ focusCell: i });
  },
  onCancel() {
    if (!selection && target === null) return;
    const f = target;
    selection = null; target = null; hover = null; message = "Abgebrochen.";
    render({ focusCell: f });
  },
  onRemove(index) {
    const name = catalog.cards[state.realms[state.activeRealmId].board[index]].name;
    const r = act({ type: "remove", cell: index }, (s) => name + " liegt wieder im Lager. " + netText(s), { undo: true });
    if (r.ok) { selection = null; target = null; hover = null; }
    render({ focusCell: index });
  },
  onUndo() {
    if (!undo) return;
    const r = act({ type: "restoreBoard", board: undo.board }, (s) => "Letzte Änderung am Beet rückgängig gemacht. " + netText(s));
    undo = null; selection = null; target = null; hover = null;
    if (!r.ok) message = message || "Rückgängig geht nicht mehr.";
    render();
  },
  onClear() {
    const r = act({ type: "clearBoard" }, (s) => "Das Beet ist leer, alle Karten sind wieder frei. Deine Vorlagen bleiben. " + netText(s), { undo: true });
    if (r.ok) { selection = null; target = null; hover = null; }
    render();
  },
  onFuse(cardId, bulk) {
    const name = catalog.cards[cardId].name;
    const r = act({ type: "fuse", cardId, bulk }, (s, res) => {
      const used = res.steps.reduce((sum, x) => sum + x.cost, 0);
      return name + ": Level " + res.steps[0].from + " auf " + res.level + ", " + used + " freie Kopien verbraucht. " + netText(s);
    });
    if (r.ok) { target = null; hover = null; }
    render();
  },
  onLayoutSave(name) {
    const r = act({ type: "layoutSave", name }, () => "Vorlage gespeichert.");
    if (r.ok) $("layoutName").value = "";
    render();
  },
  onLayoutLoad(id) {
    const l = state.realms[state.activeRealmId].layouts.find((x) => x.id === id);
    const r = act({ type: "layoutLoad", id }, (s) => "Vorlage „" + l.name + "“ geladen. " + netText(s), { undo: true });
    if (r.ok) { selection = null; target = null; hover = null; }
    render();
  },
  onLayoutRename(id, name) {
    const r = act({ type: "layoutRename", id, name }, () => "Vorlage umbenannt.");
    if (r.ok) $("layoutName").value = "";
    render();
  },
  onLayoutAsk(kind, id) { confirmAsk = { kind, id }; message = kind === "delete" ? "Vorlage wirklich löschen?" : "Vorlage mit dem aktuellen Beet überschreiben?"; render(); },
  onLayoutConfirmCancel() { confirmAsk = null; message = "Nichts verändert."; render(); },
  onLayoutConfirm() {
    if (!confirmAsk) return;
    const { kind, id } = confirmAsk;
    act({ type: kind === "delete" ? "layoutDelete" : "layoutOverwrite", id }, () => (kind === "delete" ? "Vorlage gelöscht." : "Vorlage überschrieben."));
    confirmAsk = null;
    render();
  },
  onPackCount(id, n) { packCounts[id] = n; render(); },
  onBuy(packId) {
    const count = packCounts[packId] ?? 1;
    const r = act({ type: "buyPack", packId, count }, (s, res) => count + (count === 1 ? " Paket" : " Pakete") + " geöffnet, " + res.drawn.length + " Karten erhalten.");
    render();
    if (r.ok) view.showPackResult(r.result, model());
  },
};

// ---------- Einstellungen, Export, Import ----------

function wireSettings() {
  $("reducedMotion").addEventListener("change", (e) => {
    state = { ...state, settings: { ...state.settings, reducedMotion: e.target.checked } };
    flush(); render();
  });
  $("reportBtn").addEventListener("click", () => { if (state.lastOfflineReport) view.showReport(state.lastOfflineReport, catalog); });
  $("exportBtn").addEventListener("click", () => {
    flush();
    $("saveText").value = serialize(state);
    message = "Export-Text steht im Feld. Kopiere ihn an einen sicheren Ort.";
    render();
    $("saveText").select();
  });
  $("checkImportBtn").addEventListener("click", () => {
    const r = parseSave(catalog, $("saveText").value.trim());
    pendingImport = null;
    $("applyImportBtn").hidden = true;
    if (!r.ok) { $("importNote").textContent = r.error + " Dein aktueller Spielstand bleibt unverändert."; return; }
    pendingImport = r.state;
    const rs = r.state.realms[r.state.activeRealmId];
    $("importNote").textContent = "Gültig. Enthält " + Object.values(catalog.currencies).map((c) => c.name + " " + fmt(rs.balances[c.id] ?? 0n, 0)).join(", ")
      + ". Beim Übernehmen wird dein aktueller Spielstand ersetzt, ohne Extra-Ertrag. Exportiere ihn vorher, wenn du ihn behalten willst.";
    $("applyImportBtn").hidden = false;
  });
  $("applyImportBtn").addEventListener("click", () => {
    if (!pendingImport || readOnly) return;
    const next = adoptImport(pendingImport, state.revision, Date.now());
    const wasBlocked = saveBlocked;
    saveBlocked = false; // ein gueltiger Import darf einen kaputten Save ersetzen, weil der Nutzer es bestaetigt hat
    const c = commitState(next);
    if (!c.ok) { saveBlocked = wasBlocked; $("importNote").textContent = c.error; return; }
    state = c.state; pendingImport = null; selection = null; target = null; hover = null; undo = null; confirmAsk = null; layoutErrors = []; lastPerf = performance.now(); lastWall = Date.now();
    $("applyImportBtn").hidden = true;
    $("importNote").textContent = "Spielstand übernommen.";
    message = "Spielstand importiert.";
    render();
  });
  const showReset = (on) => { $("resetYes").hidden = !on; $("resetNo").hidden = !on; $("resetBtn").hidden = on; };
  $("resetBtn").addEventListener("click", () => { showReset(true); message = "Wirklich neu beginnen? Der Spielstand wird gelöscht."; render(); });
  $("resetNo").addEventListener("click", () => { showReset(false); message = "Alles bleibt, wie es ist."; render(); });
  $("resetYes").addEventListener("click", () => {
    if (readOnly) return;
    const fresh = createInitialState(catalog, Date.now(), newSeed());
    fresh.revision = state.revision;
    undo = null; layoutErrors = []; confirmAsk = null;
    saveBlocked = false;
    const c = commitState(fresh);
    if (!c.ok) { message = c.error; render(); return; }
    state = c.state; selection = null; target = null; hover = null; lastPerf = performance.now(); lastWall = Date.now();
    showReset(false);
    message = "Neues Beet begonnen.";
    render();
  });
}

// ---------- Start ----------

async function boot() {
  storage = getStorage();
  const now = Date.now();
  const loaded = loadSave(catalog, storage);
  let fresh = false;
  if (loaded.ok && !loaded.empty) state = loaded.state;
  else if (loaded.ok && loaded.empty) { state = createInitialState(catalog, now, newSeed()); fresh = true; }
  else {
    state = createInitialState(catalog, now, newSeed());
    if (loaded.storageError) storageOk = false;
    else { saveBlocked = true; if (loaded.raw) $("saveText").value = loaded.raw; }
  }

  readOnly = !(await acquireWriterLock());

  view = createView(handlers);
  wireSettings();

  if (!readOnly) {
    if (!fresh && !saveBlocked && storageOk) {
      settling = true;
      $("message").textContent = "Abwesenheit wird abgerechnet …";
      const r = await settleOfflineAsync(catalog, state, now, { onProgress: (p) => { $("message").textContent = "Abwesenheit wird abgerechnet: " + Math.round(p * 100) + " %"; } });
      settling = false;
      state = r.state;
      maybeReport(r.report);
    }
    const c = commitState(state);
    if (c.ok) state = c.state;
    message = fresh ? "Willkommen im Startbeet. Wähle eine Karte und dann ein Feld. Die Vorschau zeigt dir vorher, was sich ändert." : "Spielstand geladen.";
  } else {
    message = "Nur Lesen: dieses Beet ist in einem anderen Tab geöffnet.";
  }
  lastPerf = performance.now();
  lastWall = Date.now();
  render();

  setInterval(() => {
    if (document.hidden || readOnly || settling) return;
    if (stalled()) { settleAsync(); return; }
    accountNow();
    const m = model();
    view.renderWallets(m);
    if (!dragActive && statusSig(m) !== lastSig) { lastSig = statusSig(m); const f = document.activeElement?.dataset?.cell; render({ focusCell: f === undefined ? undefined : Number(f) }); }
    else if (pendingReport && !dragActive) render();
  }, 250);

  setInterval(() => { if (!document.hidden) flush(); }, catalog.balance.autosaveSeconds * 1000);

  document.addEventListener("visibilitychange", () => {
    if (readOnly || settling) return;
    if (document.visibilityState === "hidden") { flush(); return; }
    // Rueckkehr: Abwesenheit ueber dieselbe Offline-Berechnung mit Cap, danach neue Zeitbasis
    settleAsync();
  });
  attachGamepad({
    onTab: (d) => handlers.onTab(TABS[(TABS.indexOf(activeTab) + d + TABS.length) % TABS.length]),
    onCancel: () => handlers.onCancel(),
    onStatus: (on, name) => { gamepadName = on ? name : ""; render(); },
  });
  window.addEventListener("pagehide", flush);
}

boot();
