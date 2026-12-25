// Board: Nachbarschaft, Kanten, Platzierungsregeln, Diff fuer die Vorschau.
// Rein: keine Zeit, kein DOM, kein Storage. Alle Funktionen geben neue Werte zurueck.

export function neighbors(index, size = 3) {
  const x = index % size;
  const y = Math.floor(index / size);
  const out = [];
  if (y > 0) out.push(index - size);        // Nord
  if (x < size - 1) out.push(index + 1);    // Ost
  if (y < size - 1) out.push(index + size); // Ssued
  if (x > 0) out.push(index - 1);           // West
  return out;
}

export function emptyBoard(cells) {
  return Array(cells).fill(null);
}

export function placedCounts(board) {
  const counts = {};
  for (const id of board) if (id) counts[id] = (counts[id] ?? 0) + 1;
  return counts;
}

// frei = Bestand minus alle platzierten Exemplare des Typs in diesem Beet
export function freeCount(inventory, board, cardId) {
  const owned = inventory[cardId] ?? 0;
  const placed = placedCounts(board)[cardId] ?? 0;
  return owned - placed;
}

// Gerichtete Kanten Quelle -> Ziel. Nur orthogonal, nur Basiswerte, kein Ketteneffekt.
// Ein Effekt trifft ein Ziel nur, wenn das Ziel die genannte Waehrung produziert.
export function edges(catalog, board, size = 3) {
  const out = [];
  board.forEach((id, from) => {
    if (!id) return;
    const effects = catalog.cards[id].effects;
    if (effects.length === 0) return;
    for (const to of neighbors(from, size)) {
      const target = board[to];
      if (!target) continue;
      const tc = catalog.cards[target];
      for (const e of effects) {
        if (tc.produces[e.currency] !== undefined) {
          out.push({ from, to, currency: e.currency, permille: e.permille });
        }
      }
    }
  });
  return out;
}

const isCell = (realm, cell) =>
  Number.isInteger(cell) && cell >= 0 && cell < realm.cells && realm.unlockedSlots.includes(cell);

export function placeCard(catalog, realm, realmState, cardId, cell) {
  if (!Object.prototype.hasOwnProperty.call(catalog.cards, cardId)) return fail("Unbekannte Karte.");
  if (!isCell(realm, cell)) return fail("Dieses Feld ist nicht verfügbar.");
  if (realmState.board[cell] === cardId) return fail("Diese Karte liegt schon dort.");
  // Eine ersetzte Karte geht zurueck in die freie Menge, daher erst entfernen, dann zaehlen.
  const trial = realmState.board.slice();
  trial[cell] = null;
  if (freeCount(realmState.inventory, trial, cardId) < 1) {
    return fail(catalog.cards[cardId].name + " ist gerade nicht frei.");
  }
  trial[cell] = cardId;
  return { ok: true, board: trial };
}

export function moveCard(catalog, realm, realmState, from, to) {
  if (!isCell(realm, from) || !isCell(realm, to)) return fail("Dieses Feld ist nicht verfügbar.");
  if (from === to) return fail("Die Karte liegt schon dort.");
  if (!realmState.board[from]) return fail("Auf diesem Feld liegt keine Karte.");
  const board = realmState.board.slice();
  [board[from], board[to]] = [board[to], board[from]]; // Tausch, wenn Ziel belegt
  return { ok: true, board };
}

export function removeCard(catalog, realm, realmState, cell) {
  if (!isCell(realm, cell)) return fail("Dieses Feld ist nicht verfügbar.");
  if (!realmState.board[cell]) return fail("Auf diesem Feld liegt keine Karte.");
  const board = realmState.board.slice();
  board[cell] = null;
  return { ok: true, board };
}

function fail(error) {
  return { ok: false, error };
}

// Vergleich zweier Tick-Ergebnisse (aus economy.computeStep) fuer die Vorschau.
// Pro Karte: Netto je Waehrung (erzeugt minus verbraucht) vorher und nachher.
export function diffTicks(catalog, before, after) {
  const net = {};
  for (const c of Object.keys(catalog.currencies)) {
    net[c] = { before: before.net[c], after: after.net[c], delta: after.net[c] - before.net[c] };
  }
  const cells = [];
  const n = Math.max(before.cells.length, after.cells.length);
  for (let i = 0; i < n; i++) {
    const b = before.cells[i];
    const a = after.cells[i];
    const row = { index: i, cardIdBefore: b?.cardId ?? null, cardIdAfter: a?.cardId ?? null, currencies: {} };
    let changed = (b?.cardId ?? null) !== (a?.cardId ?? null);
    for (const c of Object.keys(catalog.currencies)) {
      const nb = b ? (b.produced[c] ?? 0n) - (b.consumed[c] ?? 0n) : 0n;
      const na = a ? (a.produced[c] ?? 0n) - (a.consumed[c] ?? 0n) : 0n;
      if (nb !== na) changed = true;
      row.currencies[c] = { before: nb, after: na };
    }
    if (changed) cells.push(row);
  }
  return { net, cells };
}

// ---------- Fuse ----------
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Regeln: nur freie Kopien, Kosten 2*L, der Gesamtbestand minus Kosten muss >= 1 bleiben.
export function fuseInfo(catalog, realmState, cardId) {
  if (!own(catalog.cards, cardId)) {
    return { cardId, ok: false, error: "Unbekannte Karte.", level: 1, max: catalog.balance.maxLevel, owned: 0, placed: 0, free: 0, cost: 0 };
  }
  const level = realmState.levels[cardId] ?? 1;
  const max = catalog.balance.maxLevel;
  const owned = realmState.inventory[cardId] ?? 0;
  const placed = placedCounts(realmState.board)[cardId] ?? 0;
  const free = owned - placed;
  const cost = catalog.balance.fuseCostPerLevel * level;
  let error = null;
  if (level >= max) error = "Höchstes Level erreicht.";
  else if (free < cost) error = "Es fehlen " + (cost - free) + " freie Kopien (gebraucht " + cost + ", frei " + free + ").";
  else if (owned - cost < 1) error = "Mindestens ein Exemplar dieses Typs bleibt immer erhalten.";
  return { cardId, level, max, owned, placed, free, cost, ok: error === null, error };
}

// Fuse einmal oder (bulk) so oft wie gueltig. Ergebnis: neuer Bestand und neue Level.
export function fuseCard(catalog, realmState, cardId, bulk) {
  let rs = { ...realmState, inventory: { ...realmState.inventory }, levels: { ...realmState.levels } };
  const steps = [];
  for (;;) {
    const info = fuseInfo(catalog, rs, cardId);
    if (!info.ok) {
      if (steps.length === 0) return { ok: false, error: info.error };
      break;
    }
    rs.inventory[cardId] -= info.cost;
    rs.levels[cardId] = info.level + 1;
    steps.push({ from: info.level, to: info.level + 1, cost: info.cost });
    if (!bulk) break;
  }
  return { ok: true, inventory: rs.inventory, levels: rs.levels, steps };
}

// ---------- Layouts ----------
export function layoutNameError(catalog, layouts, name, exceptId = null) {
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (n.length === 0) return { error: "Bitte gib der Vorlage einen Namen." };
  if (n.length > catalog.balance.layoutNameMax) return { error: "Der Name darf höchstens " + catalog.balance.layoutNameMax + " Zeichen haben." };
  if (/[\u0000-\u001f\u007f]/.test(n)) return { error: "Der Name enthält ungültige Zeichen." };
  const dup = layouts.find((l) => l.id !== exceptId && l.name.toLowerCase() === n.toLowerCase());
  if (dup) return { error: "Eine Vorlage mit diesem Namen gibt es schon." };
  return { name: n };
}

// Pruefung vor dem Laden: nichts wird teilweise geladen. Bestand zaehlt komplett,
// weil die alte Belegung beim Laden zurueckgegeben wird.
export function validateLayoutLoad(catalog, realm, realmState, layoutBoard) {
  const errors = [];
  const need = {};
  layoutBoard.forEach((id, i) => {
    if (!id) return;
    if (!own(catalog.cards, id)) { errors.push("Feld " + (i + 1) + ": unbekannte Karte."); return; }
    if (!realm.unlockedSlots.includes(i)) errors.push("Feld " + (i + 1) + " ist gesperrt, in der Vorlage liegt dort " + catalog.cards[id].name + ".");
    need[id] = (need[id] ?? 0) + 1;
  });
  for (const [id, n] of Object.entries(need)) {
    const have = realmState.inventory[id] ?? 0;
    if (n > have) errors.push(catalog.cards[id].name + ": " + n + " gebraucht, " + have + " vorhanden (" + (n - have) + " fehlen).");
  }
  return { ok: errors.length === 0, errors };
}

// Ein Beet-Zustand darf wiederhergestellt werden, wenn er zum aktuellen Bestand und den freien Feldern passt.
export function validateBoardRestore(catalog, realm, realmState, board) {
  if (!Array.isArray(board) || board.length !== realm.cells) return { ok: false, errors: ["Ungültiges Beet."] };
  return validateLayoutLoad(catalog, realm, realmState, board);
}
