// UI: rendert einen Snapshot und meldet Eingaben ueber Handler. Besitzt keine Wirtschaftswerte.
// Dynamische Texte laufen ausschliesslich ueber textContent.

import { fmt, fmtSigned, fmtDuration } from "./format.js";
import { artSvg, RARITY_SYMBOL } from "./art.js";
import { SORTS } from "./collection.js";
import { attachDnd } from "./dnd.js";

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v; // nur fuer statische Art-Strings
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else if (v !== false && v != null) n.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) n.append(kid);
  return n;
}

const pct = (permille) => (permille / 10).toFixed(1).replace(".", ",") + " %";
const btn = (text, onclick, cls = "btn", extra = {}) => el("button", { type: "button", class: cls, onclick, text, ...extra });

export function createView(h) {
  const board = $("board");

  board.addEventListener("keydown", (ev) => {
    const cell = ev.target.closest?.("[data-cell]");
    if (ev.key === "Escape") { h.onCancel(); return; }
    if (!cell) return;
    const i = Number(cell.dataset.cell);
    let next = null;
    if (ev.key === "ArrowLeft" && i % 3 > 0) next = i - 1;
    else if (ev.key === "ArrowRight" && i % 3 < 2) next = i + 1;
    else if (ev.key === "ArrowUp" && i >= 3) next = i - 3;
    else if (ev.key === "ArrowDown" && i < 6) next = i + 3;
    if (next !== null) {
      ev.preventDefault();
      board.querySelector('[data-cell="' + next + '"]')?.focus();
    }
  });

  // Tabs (ARIA-Muster): Pfeiltasten, Home und Ende wechseln, Aktivierung folgt dem Fokus
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => h.onTab(t.dataset.tab));
    t.addEventListener("keydown", (ev) => {
      let j = null;
      if (ev.key === "ArrowRight") j = (i + 1) % tabs.length;
      else if (ev.key === "ArrowLeft") j = (i + tabs.length - 1) % tabs.length;
      else if (ev.key === "Home") j = 0;
      else if (ev.key === "End") j = tabs.length - 1;
      if (j !== null) { ev.preventDefault(); tabs[j].focus(); h.onTab(tabs[j].dataset.tab); }
    });
  });
  const readFilters = () => ({ query: $("fQuery").value, role: $("fRole").value, rarity: $("fRarity").value, sort: $("fSort").value });
  for (const id of ["fQuery", "fRole", "fRarity", "fSort"]) {
    $(id).addEventListener(id === "fQuery" ? "input" : "change", () => h.onFilter(readFilters()));
  }
  $("fReset").addEventListener("click", () => h.onFilter({ query: "", role: "", rarity: "", sort: "role" }));
  attachDnd({ boardEl: board, handEl: $("hand"), h });

  $("undoBtn").addEventListener("click", () => h.onUndo());
  $("clearBtn").addEventListener("click", () => h.onClear());
  $("layoutSaveBtn").addEventListener("click", () => h.onLayoutSave($("layoutName").value));
  $("packSkip").addEventListener("click", () => { $("packBody").classList.add("skipped"); $("packSkip").hidden = true; });

  function renderWallets(m) {
    const box = $("wallets");
    if (box.children.length !== m.currencies.length) {
      box.replaceChildren(...m.currencies.map((c) =>
        el("div", { class: "wallet", "data-cur": c.id },
          el("span", { class: "w-name", text: c.name }),
          el("span", { class: "w-val" }),
          el("span", { class: "w-net" }))));
    }
    for (const c of m.currencies) {
      const w = box.querySelector('[data-cur="' + c.id + '"]');
      w.querySelector(".w-val").textContent = fmt(m.balances[c.id], 0);
      const net = m.net[c.id];
      w.querySelector(".w-net").textContent = fmtSigned(net) + " pro Sekunde" + (m.throttled && c.id === "dew" ? " (knapp)" : "");
    }
    renderShopAfford(m);
  }

  function cellStatus(m, i) {
    const t = m.tickCells[i];
    if (!t) return "";
    const parts = [];
    for (const c of m.currencies) {
      const n = (t.produced[c.id] ?? 0n) - (t.consumed[c.id] ?? 0n);
      if (n !== 0n) parts.push(fmtSigned(n) + " " + c.name);
    }
    if (t.supply && t.supply.got < t.supply.need) parts.push("Tau knapp");
    return parts.join(", ");
  }

  function renderBoard(m, focusCell) {
    const kids = [];
    for (let i = 0; i < m.cells; i++) {
      const id = m.board[i];
      const card = id ? m.cards[id] : null;
      const status = id ? cellStatus(m, i) : "";
      const isSel = m.selection?.kind === "cell" && m.selection.index === i;
      const isTarget = m.target === i;
      const locked = !m.unlockedSlots.includes(i);
      const lvl = id ? m.levels[id] : 1;
      const label = "Feld " + (i + 1) + ": " + (card ? card.name + ", Level " + lvl + (status ? ", " + status : "") : locked ? "gesperrt" : "leer")
        + (isSel ? ", ausgewählt" : "") + (isTarget ? ", Ziel für die Platzierung" : "");
      kids.push(el("button", {
        type: "button", class: "cell" + (id ? " filled" : "") + (isSel ? " sel" : "") + (isTarget ? " target" : ""),
        "data-cell": i, "aria-label": label, "aria-pressed": isSel || isTarget ? "true" : "false",
        disabled: locked, onclick: () => h.onCell(i),
        onmouseenter: () => h.onHover(i), onfocus: () => h.onHover(i),
      },
        card ? el("span", { class: "art-wrap", html: artSvg(card.id) }) : el("span", { class: "empty", text: locked ? "gesperrt" : "leer" }),
        card ? el("span", { class: "cname", text: card.short + (lvl > 1 ? " L" + lvl : "") }) : null,
        card ? el("span", { class: "cstat", text: status || "ohne Ertrag" }) : null,
        isTarget ? el("span", { class: "tmark", text: "Ziel" }) : null,
      ));
    }
    board.replaceChildren(...kids);
    if (focusCell !== null && focusCell !== undefined) board.querySelector('[data-cell="' + focusCell + '"]')?.focus();
  }

  // Hand: kompakte Quelle fuer Tippen und Ziehen, immer im Beet-Tab sichtbar
  function renderHand(m) {
    $("hand").replaceChildren(...Object.values(m.cards).map((card) => {
      const free = (m.inventory[card.id] ?? 0) - (m.placed[card.id] ?? 0);
      const isSel = m.selection?.kind === "inv" && m.selection.cardId === card.id;
      return el("li", {},
        el("button", {
          type: "button", class: "hand-card" + (isSel ? " sel" : ""), "data-hand": card.id, disabled: free < 1,
          "aria-pressed": isSel ? "true" : "false",
          "aria-label": card.name + ", Level " + m.levels[card.id] + ", frei " + free + (free < 1 ? ", gerade keine freie Karte" : ", antippen oder auf ein Feld ziehen"),
          onclick: () => h.onPick(card.id),
        },
          el("span", { class: "art-wrap sm", html: artSvg(card.id) }),
          el("span", { class: "hname", text: card.short }),
          el("span", { class: "hfree", text: "frei " + free })));
    }));
  }

  function renderCollection(m) {
    // Filterfelder einmal befuellen, Werte nur setzen, wenn sie vom Zustand abweichen (Tippen nicht stoeren)
    if ($("fRole").options.length === 1) {
      for (const r of m.roles) $("fRole").append(el("option", { value: r, text: r }));
      for (const r of m.rarities) $("fRarity").append(el("option", { value: r, text: RARITY_SYMBOL[r] + " " + r }));
      for (const [k, v] of Object.entries(SORTS)) $("fSort").append(el("option", { value: k, text: v }));
    }
    if ($("fQuery") !== document.activeElement && $("fQuery").value !== m.filters.query) $("fQuery").value = m.filters.query;
    for (const [id, key] of [["fRole", "role"], ["fRarity", "rarity"], ["fSort", "sort"]]) if ($(id).value !== m.filters[key]) $(id).value = m.filters[key];
    $("fCount").textContent = m.collection.length + " von " + m.collectionTotal + " Karten";
    const list = $("collection");
    const items = m.collection.map((it) => {
      const isSel = (m.selection?.kind === "inv" && m.selection.cardId === it.id);
      return el("li", {},
        el("button", {
          type: "button", class: "col-card" + (isSel ? " sel" : ""), "aria-pressed": isSel ? "true" : "false",
          "aria-label": it.name + ", Level " + it.level + ", " + it.rarity + ", " + it.role + ", Ertrag " + it.yieldText + ", frei " + it.free + ", platziert " + it.placed,
          onclick: () => h.onPick(it.id),
        },
          el("span", { class: "art-wrap sm", html: artSvg(it.id) }),
          el("span", { class: "col-text" },
            el("span", { class: "col-name", text: it.name + " (Level " + it.level + ")" }),
            el("span", { class: "col-meta", text: RARITY_SYMBOL[it.rarity] + " " + it.rarity + " | " + it.role }),
            el("span", { class: "col-meta", text: "Ertrag: " + it.yieldText }),
            el("span", { class: "col-count", text: "frei " + it.free + " | platziert " + it.placed }),
          )));
    });
    if (items.length === 0) items.push(el("li", { class: "meta", text: "Keine Karte passt zu Suche und Filtern." }));
    list.replaceChildren(...items);
  }

  // Tabelle und Liste fuer Vorher/Nachher, gemeinsam fuer Platzieren und Fuse
  function diffBlock(m, p) {
    const out = [];
    const rows = m.currencies.map((c) => {
      const n = p.diff.net[c.id];
      return el("tr", {},
        el("th", { scope: "row", text: c.name }),
        el("td", { text: fmtSigned(n.before) }),
        el("td", { text: fmtSigned(n.after) }),
        el("td", { text: n.delta === 0n ? "gleich" : (n.delta > 0n ? "mehr: " : "weniger: ") + fmtSigned(n.delta) }));
    });
    out.push(el("table", { class: "ptable" },
      el("caption", { text: "Nächster Tick, pro Sekunde (exakt)" }),
      el("thead", {}, el("tr", {}, el("th", { text: "Währung" }), el("th", { text: "Jetzt" }), el("th", { text: "Danach" }), el("th", { text: "Unterschied" }))),
      el("tbody", {}, ...rows)));
    if (p.diff.cells.length) {
      const ul = el("ul", { class: "plist" });
      for (const row of p.diff.cells) {
        const id = row.cardIdAfter ?? row.cardIdBefore;
        const name = id ? m.cards[id].name : "Feld";
        const bits = m.currencies
          .filter((c) => row.currencies[c.id].before !== row.currencies[c.id].after)
          .map((c) => c.name + " von " + fmtSigned(row.currencies[c.id].before) + " auf " + fmtSigned(row.currencies[c.id].after));
        const what = row.cardIdBefore !== row.cardIdAfter
          ? (row.cardIdAfter ? m.cards[row.cardIdAfter].name + " neu auf Feld " + (row.index + 1) : "Feld " + (row.index + 1) + " wird frei")
          : name + " auf Feld " + (row.index + 1);
        ul.append(el("li", { text: what + (bits.length ? ": " + bits.join(", ") : "") }));
      }
      out.push(el("p", { class: "ph", text: "Betroffene Pflanzen:" }), ul);
    }
    if (p.after.throttled) {
      for (const cell of p.after.cells) {
        if (cell?.supply && cell.supply.got < cell.supply.need) {
          const o = Object.entries(cell.produced).map(([c, v]) => fmt(v) + " statt " + fmt(cell.full[c]) + " " + m.currencyNames[c]).join(", ");
          out.push(el("p", { class: "warn", text: "Tau-Knappheit: " + m.cards[cell.cardId].name + " bekommt nur " + fmt(cell.supply.got) + " von " + fmt(cell.supply.need) + " Tau und liefert " + o + "." }));
        }
      }
    }
    const e = p.estimate;
    if (p.after.throttled || e.before.throttled || e.after.throttled) {
      const bits = m.currencies.map((c) => c.name + " " + fmtSigned(e.before.net[c.id]) + " auf " + fmtSigned(e.after.net[c.id]));
      out.push(el("p", { class: "est", text: "Schätzung auf Dauer (nicht exakt), pro Sekunde: " + bits.join(", ") + "." }));
    }
    return out;
  }

  function previewBlock(m) {
    const p = m.preview;
    if (!p) return null;
    const box = el("div", { class: "preview" });
    if (!p.ok) { box.append(el("p", { class: "warn", text: p.error })); return box; }
    box.append(el("h4", { text: p.title }), ...diffBlock(m, p));
    const actions = el("div", { class: "pactions" });
    if (m.canConfirm) actions.append(btn(m.confirmLabel, () => h.onConfirm(), "btn primary"));
    actions.append(btn("Abbrechen", () => h.onCancel()));
    box.append(actions);
    return box;
  }

  function fuseBlock(m) {
    const f = m.fuse;
    if (!f) return null;
    const i = f.info;
    const box = el("div", { class: "fuse" });
    box.append(el("h4", { text: "Fuse: " + m.cards[i.cardId].name + " Level " + i.level + (i.level < i.max ? " auf " + (i.level + 1) : " (Maximum)") }));
    box.append(el("p", { class: "meta", text: "Besitz " + i.owned + ", davon platziert " + i.placed + " und frei " + i.free + ". Kosten für die nächste Stufe: " + (i.level < i.max ? i.cost + " freie Kopien" : "keine") + ". Ein Exemplar bleibt immer erhalten, platzierte Karten werden nie verbraucht. Der Levelbonus wirkt nur auf die Produktion, nicht auf den Verbrauch." }));
    if (!i.ok) { box.append(el("p", { class: "warn", text: i.error })); return box; }
    box.append(...diffBlock(m, f.preview));
    if (f.bulk && f.bulk.steps.length > 1) {
      const used = f.bulk.steps.reduce((s, x) => s + x.cost, 0);
      box.append(el("p", { text: "Bulk-Fuse: bis Level " + f.bulk.steps[f.bulk.steps.length - 1].to + ", verbraucht " + used + " freie Kopien (" + f.bulk.steps.map((x) => x.cost).join(" + ") + ")." }));
    }
    const actions = el("div", { class: "pactions" });
    actions.append(btn("Fuse auf Level " + (i.level + 1), () => h.onFuse(i.cardId, false), "btn primary", { disabled: m.readOnly }));
    if (f.bulk && f.bulk.steps.length > 1) actions.append(btn("Bulk-Fuse bis Level " + f.bulk.steps[f.bulk.steps.length - 1].to, () => h.onFuse(i.cardId, true), "btn", { disabled: m.readOnly }));
    box.append(actions);
    return box;
  }

  function renderInspector(m) {
    const box = $("inspector");
    const kids = [];
    const card = m.inspectCard ? m.cards[m.inspectCard] : null;
    if (card) {
      kids.push(el("div", { class: "insp-head" },
        el("span", { class: "art-wrap md", html: artSvg(card.id) }),
        el("div", {},
          el("h3", { text: card.name }),
          el("p", { class: "meta", text: RARITY_SYMBOL[card.rarity] + " " + card.rarity + " | " + card.role + " | Level " + m.levels[card.id] }),
          el("p", { text: card.text }))));
      if (m.selection?.kind === "cell") {
        kids.push(el("div", { class: "pactions" }, btn("Zurück ins Lager", () => h.onRemove(m.selection.index))));
      }
    } else {
      kids.push(el("p", { text: "Wähle eine Karte in der Sammlung oder auf dem Beet. Dann ein Feld wählen, die Vorschau lesen und bestätigen." }));
    }
    const pv = previewBlock(m);
    if (pv) kids.push(pv);
    box.replaceChildren(...kids);
  }

  // Sammlung: Detail mit Effekt, Kosten und Fuse
  function renderDetail(m) {
    const box = $("detail");
    const card = m.inspectCard ? m.cards[m.inspectCard] : null;
    if (!card) { box.replaceChildren(el("p", { text: "Wähle links eine Karte. Hier siehst du ihren Effekt und kannst Kopien zusammenführen (Fuse)." })); return; }
    const kids = [el("div", { class: "insp-head" },
      el("span", { class: "art-wrap md", html: artSvg(card.id) }),
      el("div", {},
        el("h3", { text: card.name }),
        el("p", { class: "meta", text: RARITY_SYMBOL[card.rarity] + " " + card.rarity + " | " + card.role + " | Level " + m.levels[card.id] }),
        el("p", { text: card.text })))];
    kids.push(el("div", { class: "pactions" }, btn("Auf dem Beet platzieren", () => h.onGoBed(), "btn")));
    const fb = fuseBlock(m);
    if (fb) kids.push(fb);
    box.replaceChildren(...kids);
  }

  function setTab(name) {
    document.querySelectorAll('[role="tab"]').forEach((t) => {
      const on = t.dataset.tab === name;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('[role="tabpanel"]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  }

  function renderLayouts(m) {
    const ul = $("layoutList");
    const items = m.layouts.map((l) => {
      const confirming = m.confirm && m.confirm.id === l.id ? m.confirm.kind : null;
      const count = l.board.filter(Boolean).length;
      const row = el("li", { class: "layout-row" },
        el("div", { class: "layout-name" },
          el("strong", { text: l.name }),
          el("span", { class: "meta", text: " (" + count + " Pflanzen)" })));
      const acts = el("div", { class: "row tight" });
      if (confirming) {
        acts.append(
          el("span", { class: "meta", text: confirming === "delete" ? "Vorlage wirklich löschen?" : "Mit dem aktuellen Beet überschreiben?" }),
          btn("Ja", () => h.onLayoutConfirm(), "btn primary"),
          btn("Nein", () => h.onLayoutConfirmCancel()));
      } else {
        acts.append(
          btn("Laden", () => h.onLayoutLoad(l.id), "btn", { "aria-label": "Vorlage " + l.name + " laden", disabled: m.readOnly }),
          btn("Überschreiben", () => h.onLayoutAsk("overwrite", l.id), "btn", { "aria-label": "Vorlage " + l.name + " überschreiben", disabled: m.readOnly }),
          btn("Umbenennen", () => h.onLayoutRename(l.id, $("layoutName").value), "btn", { "aria-label": "Vorlage " + l.name + " mit dem Namen im Feld umbenennen", disabled: m.readOnly }),
          btn("Löschen", () => h.onLayoutAsk("delete", l.id), "btn danger", { "aria-label": "Vorlage " + l.name + " löschen", disabled: m.readOnly }));
      }
      row.append(acts);
      return row;
    });
    if (items.length === 0) items.push(el("li", { class: "meta", text: "Noch keine Vorlage gespeichert." }));
    ul.replaceChildren(...items);
    $("layoutSlotsInfo").textContent = m.layouts.length + " von " + m.layoutMax + " Plätzen belegt.";
    $("layoutSaveBtn").disabled = m.readOnly || m.layouts.length >= m.layoutMax;
    $("clearBtn").disabled = m.readOnly || m.board.every((x) => x === null);
    const errBox = $("layoutErrors");
    errBox.replaceChildren(...(m.layoutErrors.length
      ? [el("p", { class: "warn", text: m.layoutErrorTitle }), el("ul", { class: "plist" }, ...m.layoutErrors.map((t) => el("li", { text: t })))]
      : []));
  }

  function renderShop(m) {
    const box = $("shopList");
    box.replaceChildren(...m.packs.map((p) => {
      const chanceRows = p.chances.map((c) => el("tr", {},
        el("th", { scope: "row", text: m.cards[c.cardId].name }),
        el("td", { text: RARITY_SYMBOL[m.cards[c.cardId].rarity] + " " + m.cards[c.cardId].rarity }),
        el("td", { text: pct(c.permille) })));
      const sel = el("select", { id: "count-" + p.id, "aria-label": "Anzahl " + p.name, onchange: (e) => h.onPackCount(p.id, Number(e.target.value)) });
      for (let n = 1; n <= m.maxPacks; n++) sel.append(el("option", { value: n, text: n + (n === 1 ? " Paket" : " Pakete"), selected: n === p.count }));
      return el("article", { class: "pack", "data-pack": p.id },
        el("h3", { text: p.name }),
        el("p", { text: p.draws + " Ziehungen pro Paket, mit Zurücklegen. Preis pro Paket: " + p.costText + "." }),
        el("table", { class: "ptable" },
          el("caption", { text: "Chancen pro Ziehung (aktuell gültig, Summe 100 %)" }),
          el("thead", {}, el("tr", {}, el("th", { text: "Pflanze" }), el("th", { text: "Seltenheit" }), el("th", { text: "Chance" }))),
          el("tbody", {}, ...chanceRows)),
        el("div", { class: "row" },
          sel,
          btn("Kaufen", () => h.onBuy(p.id), "btn primary", { "data-buy": p.id })),
        el("p", { class: "meta", "data-afford": p.id }));
    }));
    renderShopAfford(m);
  }

  // Preis und Fehlbetrag live aktualisieren, ohne den Shop neu zu bauen
  function renderShopAfford(m) {
    for (const p of m.packs) {
      const art = $("shopList").querySelector('[data-pack="' + p.id + '"]');
      if (!art) continue;
      const aff = m.afford[p.id];
      art.querySelector("[data-afford]").textContent = "Gesamtpreis: " + aff.totalText + ". " + (aff.ok ? "Bereit." : "Dir fehlt: " + aff.missingText + ".");
      art.querySelector("[data-buy]").disabled = !aff.ok || m.readOnly;
    }
  }

  function renderSettings(m) {
    $("reducedMotion").checked = m.reducedMotion;
    $("gpStatus").textContent = m.gamepad ? "Controller verbunden: " + m.gamepad + ". D-Pad oder Stick bewegt den Fokus, A bestätigt, B bricht ab, LB und RB wechseln den Tab." : "Kein Controller erkannt. Schließe einen an und drücke eine Taste.";
    $("reportBtn").disabled = !m.lastReport;
  }

  function renderBanner(m) {
    const b = $("banner");
    const msgs = [];
    if (m.readOnly) msgs.push("Dieses Beet ist in einem anderen Tab geöffnet. Hier ist nur Lesen möglich, damit nichts überschrieben wird.");
    if (m.saveBlocked) msgs.push("Der gespeicherte Spielstand ist beschädigt oder neuer als diese Version. Er wird nicht überschrieben. Dein Spiel läuft nur im Arbeitsspeicher.");
    if (m.storageError) msgs.push("Speichern im Browser ist nicht möglich. Bitte sichere den Spielstand über Export.");
    b.hidden = msgs.length === 0;
    b.replaceChildren(...msgs.map((t) => el("p", { text: t })));
  }

  function render(m, opts = {}) {
    renderWallets(m);
    renderBoard(m, opts.focusCell);
    renderHand(m);
    renderCollection(m);
    renderInspector(m);
    renderDetail(m);
    renderLayouts(m);
    renderShop(m);
    renderSettings(m);
    renderBanner(m);
    $("undoBtn").hidden = !m.canUndo;
    setTab(m.activeTab);
    $("message").textContent = m.message;
    document.documentElement.classList.toggle("reduce-motion", m.reducedMotion);
  }

  function showReport(r, catalog) {
    const body = $("reportBody");
    const lines = [];
    if (r.clockWentBack) {
      lines.push(el("p", { text: "Die Uhr deines Geräts steht vor dem letzten Speicherzeitpunkt. Es gibt deshalb keinen Abwesenheitsertrag. Du kannst ganz normal weiterspielen." }));
    }
    lines.push(el("p", { text: "Vergangene Zeit: " + fmtDuration(r.elapsedMs) + ". Vergütet: " + fmtDuration(r.creditedMs) + ". Geltendes Limit: " + fmtDuration(r.capMs) + "." + (r.capped ? " Zeit über dem Limit zählt nicht." : "") }));
    for (const [rid, cur] of Object.entries(r.deltas)) {
      const ul = el("ul", {});
      for (const [c, v] of Object.entries(cur)) ul.append(el("li", { text: catalog.currencies[c].name + ": " + fmtSigned(v, 0) }));
      lines.push(el("h3", { text: catalog.realms[rid].name }), ul);
    }
    if (r.throttled) lines.push(el("p", { text: "Ein Teil der Zeit war die Produktion wegen Tau-Knappheit gebremst." }));
    lines.push(el("p", { class: "meta", text: "Der Ertrag ist schon gebucht. OK schließt nur diese Ansicht." }));
    body.replaceChildren(...lines);
    const d = $("reportDialog");
    if (!d.open) (d.showModal ? d.showModal() : d.setAttribute("open", ""));
    $("reportOk").focus();
  }

  // Paketergebnis steht schon im gespeicherten Zustand. Die Anzeige ist nur Darstellung,
  // ohne Glanz, ohne Ton, ohne Seltenheitsblinken. Hoechstens ~600 ms, ueberspringbar.
  function showPackResult(res, m) {
    const body = $("packBody");
    body.classList.remove("skipped");
    const order = Object.keys(m.cards).filter((id) => res.gained[id]);
    const motion = !m.reducedMotion && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const rows = order.slice(0, 6).map((id, i) => el("li", { class: "reveal", style: "--i:" + i },
      el("span", { class: "art-wrap sm", html: artSvg(id) }),
      el("span", { text: m.cards[id].name + " ×" + res.gained[id] + " (" + RARITY_SYMBOL[m.cards[id].rarity] + " " + m.cards[id].rarity + ")" })));
    const more = order.slice(6).map((id) => el("li", { class: "plain", text: m.cards[id].name + " ×" + res.gained[id] }));
    body.replaceChildren(
      el("p", { text: res.count + (res.count === 1 ? " Paket" : " Pakete") + " geöffnet, " + res.drawn.length + " Karten sind jetzt in deiner Sammlung." }),
      el("ul", { class: "reveal-list" }, ...rows, ...more));
    $("packSkip").hidden = !motion;
    body.classList.toggle("no-motion", !motion);
    const d = $("packDialog");
    if (!d.open) (d.showModal ? d.showModal() : d.setAttribute("open", ""));
    $("packOk").focus();
  }

  return { render, renderWallets, renderBoard, renderInspector, showReport, showPackResult, setTab };
}
