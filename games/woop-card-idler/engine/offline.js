// Zeitabrechnung: gleicher Ganzsekunden-Schritt fuer aktive Zeit und Abwesenheit.
// Nimmt "jetzt" immer als Eingabe. Keine Uhr, kein DOM, kein Storage.
// Jeder Zustand ist ein Wert; Funktionen geben einen neuen Zustand zurueck.

import { runSteps } from "./economy.js";

export const STEP_MS = 1000;

function prestigePermille() {
  return 1000n; // Slice 1: kein dauerhafter Prestige-Faktor
}

export function capMsFor(state) {
  return state.prestige.capHours * 3600 * 1000;
}

function planAdvance(catalog, state, elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new RangeError("elapsedMs muss >= 0 sein");
  const total = state.remainderMs + Math.floor(elapsedMs);
  const steps = Math.floor(total / STEP_MS);
  if (steps > catalog.balance.maxStepsPerSettle) throw new RangeError("Zu viele Schritte fuer einen Abrechnungsvorgang");
  return { steps, remainder: total % STEP_MS };
}

function applyRealmResult(catalog, next, realmId, before, r) {
  const rs = next.realms[realmId];
  const deltas = {};
  for (const c of catalog.realms[realmId].currencies) deltas[c] = r.balances[c] - before[c];
  rs.balances = r.balances;
  rs.lifetimeProduced += r.produced[catalog.realms[realmId].mainCurrency];
  return deltas;
}

// Rechnet elapsedMs ab: alle freigeschalteten Beete parallel, Rest-ms bleibt erhalten.
export function advance(catalog, state, elapsedMs) {
  const { steps, remainder } = planAdvance(catalog, state, elapsedMs);
  const next = structuredClone(state);
  next.remainderMs = remainder;
  const deltas = {};
  let throttledSteps = 0;
  for (const realmId of state.unlockedRealms) {
    const rs = next.realms[realmId];
    const before = { ...rs.balances };
    const r = runSteps(catalog, realmId, rs, steps, prestigePermille());
    deltas[realmId] = applyRealmResult(catalog, next, realmId, before, r);
    throttledSteps += r.throttledSteps;
  }
  return { state: next, steps, deltas, throttledSteps };
}

export const CHUNK_STEPS = 4096;
const defaultYield = () => new Promise((r) => setTimeout(r, 0));

// Gleiches Ergebnis wie advance(), aber in Bloecken mit Pausen dazwischen, damit die Oberflaeche
// bei langen Abwesenheiten nicht einfriert. Der Zustand wird erst am Ende als Ganzes zurueckgegeben,
// waehrend der Teilabrechnung wird nichts veroeffentlicht. onProgress(0..1) ist optional.
export async function advanceAsync(catalog, state, elapsedMs, opts = {}) {
  const chunk = opts.chunk ?? CHUNK_STEPS;
  const yieldFn = opts.yieldFn ?? defaultYield;
  const { steps, remainder } = planAdvance(catalog, state, elapsedMs);
  const next = structuredClone(state);
  next.remainderMs = remainder;
  const deltas = {};
  let throttledSteps = 0;
  const realms = state.unlockedRealms;
  const totalWork = steps * realms.length;
  let doneWork = 0;
  for (const realmId of realms) {
    const rs = next.realms[realmId];
    const before = { ...rs.balances };
    let balances = { ...rs.balances };
    const produced = {};
    const consumed = {};
    for (const c of Object.keys(catalog.currencies)) { produced[c] = 0n; consumed[c] = 0n; }
    let done = 0;
    while (done < steps) {
      const n = Math.min(chunk, steps - done);
      const r = runSteps(catalog, realmId, { ...rs, balances }, n, prestigePermille());
      balances = r.balances;
      for (const c of Object.keys(produced)) { produced[c] += r.produced[c]; consumed[c] += r.consumed[c]; }
      throttledSteps += r.throttledSteps;
      done += n;
      doneWork += n;
      if (opts.onProgress) opts.onProgress(totalWork === 0 ? 1 : doneWork / totalWork);
      if (done < steps) await yieldFn();
    }
    deltas[realmId] = applyRealmResult(catalog, next, realmId, before, { balances, produced, consumed });
  }
  return { state: next, steps, deltas, throttledSteps };
}

// Aktive Zeit (monotone Uhr, vom Controller gemessen). High-water der UTC-Zeit wird mitgezogen.
export function accountOnline(catalog, state, dtMs, nowUtcMs) {
  const r = advance(catalog, state, dtMs);
  r.state.lastAccountedUtcMs = Math.max(state.lastAccountedUtcMs, nowUtcMs);
  return r;
}

function settlePlan(state, nowUtcMs) {
  const last = state.lastAccountedUtcMs;
  const nowOk = Number.isFinite(nowUtcMs);
  const clockWentBack = nowOk && nowUtcMs < last;
  const raw = nowOk ? Math.max(0, nowUtcMs - last) : 0;
  const capMs = capMsFor(state);
  return { last, nowOk, clockWentBack, raw, capMs, credited: Math.min(raw, capMs) };
}

function settleFinish(state, nowUtcMs, p, r) {
  r.state.lastAccountedUtcMs = p.nowOk ? Math.max(p.last, nowUtcMs) : p.last;
  const report = {
    id: String(r.state.lastAccountedUtcMs) + "-" + String(state.revision),
    elapsedMs: p.raw,
    creditedMs: p.credited,
    capMs: p.capMs,
    capped: p.raw > p.capMs,
    clockWentBack: p.clockWentBack,
    throttled: r.throttledSteps > 0,
    deltas: r.deltas,
  };
  if (p.credited > 0 || p.clockWentBack) r.state.lastOfflineReport = report;
  return { state: r.state, report, steps: r.steps };
}

// Start/Resume: Abwesenheit seit dem High-water-Zeitstempel, begrenzt durch den Cap.
// Rueckwaerts gestellte Uhr -> keine Ernte. Der Rest ueber dem Cap verfaellt bewusst.
export function settleOffline(catalog, state, nowUtcMs) {
  const p = settlePlan(state, nowUtcMs);
  return settleFinish(state, nowUtcMs, p, advance(catalog, state, p.credited));
}

export async function settleOfflineAsync(catalog, state, nowUtcMs, opts = {}) {
  const p = settlePlan(state, nowUtcMs);
  return settleFinish(state, nowUtcMs, p, await advanceAsync(catalog, state, p.credited, opts));
}
