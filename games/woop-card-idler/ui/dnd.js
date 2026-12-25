// Drag & Drop per Pointer Events (Maus, Touch, Stift). Kein HTML5-DnD.
// Ziehbar: freie Karten in der Hand und belegte Beetfelder. Tippen und Klicken bleibt als Alternative:
// bis die Bewegung die Schwelle ueberschreitet, passiert nichts und der normale Klick laeuft.
// Waehrend des Ziehens wird nichts neu gerendert (der Controller pausiert das Neuzeichnen).

import { artSvg } from "./art.js";

const THRESHOLD_MOUSE = 6;
const THRESHOLD_TOUCH = 10;

export function attachDnd({ boardEl, handEl, h, win = window, doc = document }) {
  let st = null; // { pointerId, x0, y0, source, srcEl, dragging, over, result, ghost, label }

  function sourceFrom(target) {
    const hand = target.closest?.("[data-hand]");
    if (hand && !hand.disabled) return { source: { kind: "inv", cardId: hand.dataset.hand }, el: hand };
    const cell = target.closest?.(".cell.filled");
    if (cell && !cell.disabled) return { source: { kind: "cell", index: Number(cell.dataset.cell) }, el: cell };
    return null;
  }

  function onDown(ev) {
    if (st || !ev.isPrimary || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    const s = sourceFrom(ev.target);
    if (!s) return;
    st = { pointerId: ev.pointerId, x0: ev.clientX, y0: ev.clientY, pointerType: ev.pointerType, source: s.source, srcEl: s.el, dragging: false, over: null, result: null, ghost: null, label: null };
  }

  function begin(ev) {
    st.dragging = true;
    doc.body.classList.add("dragging");
    st.srcEl.classList.add("drag-source");
    try { st.srcEl.setPointerCapture(st.pointerId); } catch { /* Element evtl. schon weg */ }
    const g = doc.createElement("div");
    g.className = "ghost";
    g.setAttribute("aria-hidden", "true");
    const art = doc.createElement("span");
    art.className = "art-wrap";
    art.innerHTML = artSvg(st.source.kind === "inv" ? st.source.cardId : h.cardAt(st.source.index)); // statischer Art-String
    const label = doc.createElement("span");
    label.className = "ghost-label";
    g.append(art, label);
    doc.body.append(g);
    st.ghost = g; st.label = label;
    h.onDragStart(st.source);
    move(ev);
  }

  function cellAt(x, y) {
    const t = doc.elementFromPoint(x, y);
    const c = t?.closest?.("[data-cell]");
    return c ? Number(c.dataset.cell) : null;
  }

  function mark(index, ok) {
    boardEl.querySelectorAll("[data-drop]").forEach((e) => e.removeAttribute("data-drop"));
    if (index === null) return;
    boardEl.querySelector('[data-cell="' + index + '"]')?.setAttribute("data-drop", ok ? "ok" : "bad");
  }

  function move(ev) {
    const off = st.pointerType === "touch" ? -64 : -18; // beim Finger ueber dem Finger anzeigen
    st.ghost.style.transform = "translate(" + (ev.clientX + 14) + "px," + (ev.clientY + off) + "px)";
    const idx = cellAt(ev.clientX, ev.clientY);
    if (idx !== st.over) {
      st.over = idx;
      if (idx === null) { st.result = null; mark(null); st.label.textContent = ""; h.onDragOver(null); }
      else {
        st.result = h.onDragOver(idx);
        mark(idx, st.result.ok);
        st.label.textContent = (st.result.ok ? "gültig: " : "ungültig: ") + st.result.text;
      }
    }
  }

  function finish(commit) {
    const s = st;
    st = null;
    s.srcEl.classList.remove("drag-source");
    try { s.srcEl.releasePointerCapture(s.pointerId); } catch { /* egal */ }
    doc.body.classList.remove("dragging");
    s.ghost.remove();
    mark(null);
    // der Klick, der auf das Ziehen folgen koennte, soll nichts ausloesen
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    win.addEventListener("click", swallow, { capture: true, once: true });
    win.setTimeout(() => win.removeEventListener("click", swallow, { capture: true }), 60);
    if (commit && s.over !== null && s.result?.ok) h.onDrop(s.source, s.over);
    else h.onDragCancel(s.over !== null && s.result && !s.result.ok ? s.result.text : "");
  }

  function onMove(ev) {
    if (!st || ev.pointerId !== st.pointerId) return;
    if (!st.dragging) {
      const th = st.pointerType === "mouse" ? THRESHOLD_MOUSE : THRESHOLD_TOUCH;
      if (Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0) < th) return;
      begin(ev);
      return;
    }
    ev.preventDefault();
    move(ev);
  }

  function onUp(ev) {
    if (!st || ev.pointerId !== st.pointerId) return;
    if (!st.dragging) { st = null; return; } // war nur ein Tippen, der Klick laeuft normal
    finish(true);
  }

  function onCancel(ev) {
    if (!st || ev.pointerId !== st.pointerId) return;
    if (!st.dragging) { st = null; return; }
    finish(false);
  }

  function onKey(ev) {
    if (st?.dragging && ev.key === "Escape") { ev.preventDefault(); finish(false); }
  }

  boardEl.addEventListener("pointerdown", onDown);
  handEl.addEventListener("pointerdown", onDown);
  win.addEventListener("pointermove", onMove, { passive: false });
  win.addEventListener("pointerup", onUp);
  win.addEventListener("pointercancel", onCancel);
  win.addEventListener("keydown", onKey);
  return { isDragging: () => !!st?.dragging };
}
