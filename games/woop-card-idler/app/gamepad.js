// Gamepad-Unterstuetzung (Gamepad API), gekoppelt an die vorhandene Fokus-Navigation.
// Der Kern (readInputs, pollActions, pickNext) ist rein und testbar. attachGamepad haengt ihn an das DOM.
//
// Standard-Belegung: D-Pad oder linker Stick = Fokus bewegen, A = bestaetigen (klickt das fokussierte
// Element: Karte aufnehmen, Zielfeld waehlen, Ablegen), B = abbrechen oder Dialog schliessen,
// LB/RB = Tab zurueck/weiter.

export const DEADZONE = 0.6;
export const FIRST_DELAY_MS = 380;
export const REPEAT_MS = 130;
const DIRS = ["up", "down", "left", "right"];

export function readInputs(pad) {
  const b = (i) => !!pad.buttons?.[i]?.pressed;
  const ax = pad.axes?.[0] ?? 0;
  const ay = pad.axes?.[1] ?? 0;
  return {
    up: b(12) || ay < -DEADZONE,
    down: b(13) || ay > DEADZONE,
    left: b(14) || ax < -DEADZONE,
    right: b(15) || ax > DEADZONE,
    confirm: b(0),
    cancel: b(1),
    tabPrev: b(4),
    tabNext: b(5),
  };
}

export const newMemory = () => ({ held: {}, last: {}, rep: {} });

// Liefert die Aktionen, die in diesem Durchlauf ausgeloest werden. Richtungen wiederholen sich beim Halten.
export function pollActions(pad, mem, now) {
  const cur = readInputs(pad);
  const acts = [];
  for (const k of Object.keys(cur)) {
    if (cur[k]) {
      if (!mem.held[k]) {
        mem.held[k] = true; mem.last[k] = now; mem.rep[k] = false;
        acts.push(k);
      } else if (DIRS.includes(k) && now - mem.last[k] >= (mem.rep[k] ? REPEAT_MS : FIRST_DELAY_MS)) {
        mem.last[k] = now; mem.rep[k] = true;
        acts.push(k);
      }
    } else {
      mem.held[k] = false; mem.rep[k] = false;
    }
  }
  return acts;
}

// Naechstes Ziel in einer Richtung. candidates: [{ id, rect:{left,top,width,height} }].
export function pickNext(dir, fromRect, candidates) {
  const c = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const f = c(fromRect);
  let best = null;
  let bestAny = null;
  for (const cand of candidates) {
    const p = c(cand.rect);
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    const main = dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
    const side = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (main <= 1) continue;
    const score = main + 2 * side;
    if (bestAny === null || score < bestAny.score) bestAny = { id: cand.id, score };
    if (main >= side * 0.4 && (best === null || score < best.score)) best = { id: cand.id, score };
  }
  return (best ?? bestAny)?.id ?? null;
}

// ---------- DOM-Anbindung ----------
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function navRoot() {
  return document.querySelector("dialog[open]") ?? document.getElementById("app") ?? document.body;
}

function visibleFocusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((e) =>
    !e.disabled && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && e.getAttribute("tabindex") !== "-1");
}

export function moveFocus(dir) {
  const root = navRoot();
  const list = visibleFocusables(root);
  if (list.length === 0) return;
  let cur = document.activeElement;
  if (!cur || !list.includes(cur)) { list[0].focus(); return; }
  // Auswahlfelder: links/rechts aendert den Wert
  if (cur.tagName === "SELECT" && (dir === "left" || dir === "right")) {
    const i = cur.selectedIndex + (dir === "right" ? 1 : -1);
    if (i >= 0 && i < cur.options.length) { cur.selectedIndex = i; cur.dispatchEvent(new Event("change", { bubbles: true })); }
    return;
  }
  const rect = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const id = pickNext(dir, rect(cur), list.filter((e) => e !== cur).map((e, i) => ({ id: e, rect: rect(e), i })));
  if (id) id.focus({ preventScroll: false });
}

// Takt per Timer (~60 Hz) statt requestAnimationFrame: laeuft auch, wenn der Browser Frames drosselt.
export function attachGamepad({ onTab, onCancel, onStatus, getPads = () => navigator.getGamepads?.() ?? [], raf = (fn) => setTimeout(fn, 16), now = () => performance.now() }) {
  const mem = newMemory();
  let running = false;
  let padIndex = null;

  const loop = () => {
    if (!running) return;
    const pads = getPads();
    const pad = padIndex !== null ? pads[padIndex] : [...pads].find(Boolean);
    if (pad) {
      for (const a of pollActions(pad, mem, now())) handle(a);
    }
    raf(loop);
  };

  function handle(a) {
    document.documentElement.classList.add("gp-active");
    const dialog = document.querySelector("dialog[open]");
    if (DIRS.includes(a)) { moveFocus(a); return; }
    if (a === "confirm") {
      const el = document.activeElement;
      if (el && navRoot().contains(el) && el !== document.body) { if (el.tagName !== "SELECT" && el.tagName !== "INPUT" || el.type === "checkbox") el.click(); }
      else moveFocus("down");
      return;
    }
    if (a === "cancel") {
      if (dialog) dialog.querySelector('button[value="ok"]')?.click();
      else onCancel?.();
      return;
    }
    if (!dialog && a === "tabPrev") onTab?.(-1);
    if (!dialog && a === "tabNext") onTab?.(1);
  }

  const start = (e) => {
    padIndex = e?.gamepad?.index ?? null;
    onStatus?.(true, e?.gamepad?.id ?? "Controller");
    if (!running) { running = true; raf(loop); }
  };
  const stop = () => {
    const any = [...getPads()].some(Boolean);
    if (!any) { running = false; padIndex = null; onStatus?.(false, ""); }
  };
  window.addEventListener("gamepadconnected", start);
  window.addEventListener("gamepaddisconnected", stop);
  // Falls beim Laden schon ein Controller aktiv ist
  const existing = [...getPads()].find(Boolean);
  if (existing) start({ gamepad: existing });
  return { handle, mem };
}
