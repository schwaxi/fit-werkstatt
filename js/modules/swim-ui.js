// Oberflaeche fuer den Baustein "Schwimmen": Bahnen als waagrechte Balken (eine Zeile pro Bahn).
import { mountLinkRow } from "../garmin-link.js";
import { expandZips } from "../zip.js";
import { t, getLang, onLang } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { swimFromFit, splitLength, mergeLengths, setStroke, setType, toggleLap, setPool, lapRanges, stats, buildSwim, STROKES } from "./swim-edit.js";

const W = { fit: null, name: "", orig: null, st: null, undo: [], sel: new Set(), anchor: null, markNew: true };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const loc = () => (getLang() === "de" ? "de-AT" : "en-GB");
const fmtDur = (s, dec = 0) => {
  if (s == null || !Number.isFinite(s)) return t("none");
  const neg = s < 0; s = Math.abs(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const xs = dec ? x.toFixed(dec).padStart(dec + 3, "0") : String(Math.round(x) === 60 ? 59 : Math.round(x)).padStart(2, "0");
  return (neg ? "-" : "") + (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + xs;
};
const fmtNum = (v, d = 0) => (v == null ? t("none") : v.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }));
const strokeName = (s) => (s ? t("st_" + s) : t("none"));

export function initSwim() {
  mountLinkRow(document.querySelector("#drop-swim").closest(".drops"), "drop-swim", "fit", "glLabelMine");
  const el = $("#drop-swim"), input = $("input", el);
  const take = (f) => f && load(f);
  input.addEventListener("change", () => take(input.files[0]));
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); take(e.dataTransfer.files[0]); });
  onLang(() => W.st && render());
  document.addEventListener("keydown", (e) => {
    if (!W.st || $("#tab-swim").hidden || e.target.closest("input,select,textarea")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if (e.key === "Escape") { W.sel.clear(); render(); }
  });
}

async function load(file) {
  const err = $("#swim-error");
  err.hidden = true;
  try {
    file = (await expandZips([file]))[0];
    const fit = readFit(new Uint8Array(await file.arrayBuffer()));
    W.fit = fit; W.name = file.name.replace(/\.fit$/i, "");
    W.orig = swimFromFit(fit); W.st = W.orig; W.undo = []; W.sel.clear(); W.anchor = null;
    const st = $(".drop-state", $("#drop-swim")); st.removeAttribute("data-i18n");
    st.textContent = "✓ " + file.name; $("#drop-swim").classList.add("done");
    $("#swim-work").hidden = false;
    render();
  } catch (e) {
    const m = String(e?.message ?? e);
    err.textContent = m === "not-fit" ? t("errNotFit") : m === "zip" || m === "zip-no-fit" ? t("errZip") : m === "not-pool-swim" ? t("errNotSwim") : t("errGeneric", { m });
    err.hidden = false;
    $("#swim-work").hidden = true;
  }
}

// ---------------------------------------------------------------- Bearbeiten
function apply(fn) {
  const next = fn(W.st);
  if (next === W.st) return;
  W.undo.push(W.st); W.st = next;
  render();
}
function undo() { if (W.undo.length) { W.st = W.undo.pop(); W.sel.clear(); render(); } }
const selIdx = () => [...W.sel].sort((a, b) => a - b);
const contiguous = (idx) => idx.length > 1 && idx.at(-1) - idx[0] === idx.length - 1;

function action(a) {
  const idx = selIdx();
  if (a === "undo") return undo();
  if (a === "reset") { if (W.st !== W.orig) { W.undo.push(W.st); W.st = W.orig; W.sel.clear(); render(); } return; }
  if (a === "none") { W.sel.clear(); return render(); }
  if (!idx.length) return;
  if (a === "split") {
    const n = Number($("#sw-n").value) || 2;
    W.sel.clear();
    // von hinten, damit die Indizes stimmen
    return apply((st) => idx.slice().reverse().reduce((s, i) => splitLength(s, i, n), st));
  }
  if (a === "merge" && contiguous(idx)) { W.sel = new Set([idx[0]]); return apply((st) => mergeLengths(st, idx[0], idx.at(-1))); }
  if (a === "rest") return apply((st) => setType(st, idx, "idle"));
  if (a === "active") return apply((st) => setType(st, idx, "active"));
  if (a === "stroke") return apply((st) => setStroke(st, idx, $("#sw-stroke").value));
  if (a === "lap") return apply((st) => (idx[0] > 0 ? toggleLap(st, idx[0]) : st));
}

// ---------------------------------------------------------------- Darstellung
function render() {
  const st = W.st, tot = stats(st, st.lengths), o = stats(W.orig, W.orig.lengths);
  const idx = selIdx(), selL = idx.map((i) => st.lengths[i]);
  const ss = selL.length ? stats(st, selL) : null;
  const s0 = W.fit.by.sessionMesgs[0];
  const date = new Date(st.lengths[0].start * 1000).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" });
  const tiles = [
    [t("swDate"), date], [t("swPool"), `<input id="sw-pool" type="number" min="10" max="100" step="1" value="${st.pool}"> m`],
    [t("swTime"), fmtDur(s0.totalTimerTime)], [t("swLengths"), tot.active], [t("distance"), fmtNum(tot.dist) + " m"],
    [t("swPace"), fmtDur(tot.pace100) + " /100 m"], [t("swSpl"), fmtNum(tot.spl, 1)], ["SWOLF", tot.swolf ?? t("none")],
    [t("avgHr"), s0.avgHeartRate ?? t("none")],
  ];
  // Balken beginnen bei halber kuerzester Bahnzeit, damit Unterschiede sichtbar sind
  const durs = st.lengths.map((l) => l.dur), maxDur = Math.max(...durs, 1), lo = Math.min(...durs) * 0.5;
  const w = (d) => 4 + ((Math.max(d, lo) - lo) / (maxDur - lo || 1)) * 96;
  const laps = lapRanges(st);
  const rows = laps.map((r, k) => {
    const part = st.lengths.slice(r.a, r.b + 1), x = stats(st, part);
    const head = `<div class="sw-lap" data-lap="${k}">
      <strong>${esc(t("swLap"))} ${k + 1}</strong>
      <span>${x.active} × ${st.pool} m = ${fmtNum(x.dist)} m</span><span>${fmtDur(x.time)}</span>
      <span>${x.pace100 ? fmtDur(x.pace100) + " /100 m" : esc(t("swRest"))}</span><span>${esc(strokeName(x.stroke))}</span>
      ${x.hr ? `<span>♥ ${x.hr.avg}</span>` : ""}
      ${k > 0 ? `<button class="mini" data-unlap="${r.a}" title="${esc(t("swUnlapT"))}">⤒ ${esc(t("swUnlap"))}</button>` : ""}
    </div>`;
    const lens = part.map((l, j) => {
      const i = r.a + j, act = l.type === "active";
      return `<div class="sw-len ${act ? "" : "idle"} ${W.sel.has(i) ? "sel" : ""}" data-i="${i}">
        <span class="no">${act ? st.lengths.slice(0, i + 1).filter((x) => x.type === "active").length : ""}</span>
        <span class="track"><span class="bar st-${act ? l.stroke ?? "x" : "idle"}" style="width:${w(l.dur)}%"></span></span>
        <span class="tm">${fmtDur(l.dur, 1)}</span>
        <span class="sk">${act ? esc(strokeName(l.stroke)) : esc(t("swRest"))}</span>
        <span class="sp">${act ? l.strokes + " " + esc(t("swStrokesShort")) : ""}</span>
      </div>`;
    }).join("");
    return head + lens;
  }).join("");

  const legend = STROKES.map((s) => `<span><i class="st-${s}"></i>${esc(strokeName(s))}</span>`).join("") + `<span><i class="st-idle"></i>${esc(t("swRest"))}</span>`;
  const can = { any: idx.length > 0, merge: contiguous(idx), lap: idx.length > 0 && idx[0] > 0 };
  $("#swim-work").innerHTML = `
    <div class="card"><div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><small>${esc(k)}</small><b>${v}</b></div>`).join("")}</div></div>
    <div class="sw-grid">
      <div class="card sw-list-card">
        <h2>${esc(t("swLengthsTitle"))}</h2>
        <p class="hint">${esc(t("swHint"))}</p>
        <div class="legend">${legend}</div>
        <div class="sw-list" id="sw-list">${rows}</div>
      </div>
      <div class="sw-side">
        <div class="card sw-tools">
          <h3>${esc(t("swSelection"))}</h3>
          <p class="sw-selinfo">${ss ? esc(t("swSelInfo", { n: idx.length, d: fmtNum(ss.dist), tm: fmtDur(ss.time, 1), s: ss.strokes })) + (ss.pace100 ? ` · ${fmtDur(ss.pace100)} /100 m` : "") : esc(t("swNoSel"))}</p>
          <div class="sw-row"><select id="sw-stroke">${STROKES.map((s) => `<option value="${s}">${esc(strokeName(s))}</option>`).join("")}</select>
            <button class="btn2" data-a="stroke" ${can.any ? "" : "disabled"}>${esc(t("swSetStroke"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="split" ${can.any ? "" : "disabled"}>✂ ${esc(t("swSplit"))}</button>
            <input id="sw-n" type="number" min="2" max="10" value="2"> <span>${esc(t("swParts"))}</span></div>
          <div class="sw-row"><button class="btn2" data-a="merge" ${can.merge ? "" : "disabled"} title="${esc(t("swMergeT"))}">⧉ ${esc(t("swMerge"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="rest" ${can.any ? "" : "disabled"}>⏸ ${esc(t("swToRest"))}</button>
            <button class="btn2" data-a="active" ${can.any ? "" : "disabled"}>▶ ${esc(t("swToActive"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="lap" ${can.lap ? "" : "disabled"}>${esc(st.lengths[idx[0]]?.lapStart && idx[0] > 0 ? t("swUnlapHere") : t("swLapHere"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="none" ${can.any ? "" : "disabled"}>${esc(t("swClearSel"))}</button>
            <button class="btn2" data-a="undo" ${W.undo.length ? "" : "disabled"}>↶ ${esc(t("swUndo"))}</button>
            <button class="btn2" data-a="reset" ${W.st !== W.orig ? "" : "disabled"}>${esc(t("swReset"))}</button></div>
        </div>
        <div class="card">
          <h3>${esc(t("result"))}</h3>
          <table class="res">
            <tr><th></th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th></tr>
            <tr><td>${esc(t("distance"))}</td><td>${fmtNum(o.dist)} m</td><td class="new">${fmtNum(tot.dist)} m</td></tr>
            <tr><td>${esc(t("swLengths"))}</td><td>${o.active}</td><td class="new">${tot.active}</td></tr>
            <tr><td>${esc(t("swLaps"))}</td><td>${lapRanges(W.orig).length}</td><td class="new">${laps.length}</td></tr>
            <tr><td>${esc(t("swPace"))}</td><td>${fmtDur(o.pace100)}</td><td class="new">${fmtDur(tot.pace100)}</td></tr>
            <tr><td>SWOLF</td><td>${o.swolf ?? t("none")}</td><td class="new">${tot.swolf ?? t("none")}</td></tr>
          </table>
          <label class="opt"><input type="checkbox" id="sw-new" ${W.markNew ? "checked" : ""}> ${esc(t("optNew"))}</label>
          <p><button class="btn" id="sw-dl">⬇ ${esc(t("download"))}</button></p>
          <ol class="howto"><li>${esc(t("howto1"))}</li><li>${esc(t("howto2"))}</li><li>${esc(t("howto3"))}</li></ol>
          <p class="note">${esc(t("swNote"))}</p>
        </div>
      </div>
    </div>`;

  // Ereignisse
  const list = $("#sw-list");
  const keep = render._scroll; if (keep != null) list.scrollTop = keep;
  list.addEventListener("scroll", () => (render._scroll = list.scrollTop));
  list.addEventListener("click", (e) => {
    const un = e.target.closest("[data-unlap]");
    if (un) { apply((s) => toggleLap(s, Number(un.dataset.unlap))); return; }
    const lap = e.target.closest(".sw-lap");
    if (lap) { const r = lapRanges(W.st)[Number(lap.dataset.lap)]; W.sel = new Set(Array.from({ length: r.b - r.a + 1 }, (_, j) => r.a + j)); W.anchor = r.a; return render(); }
    const row = e.target.closest(".sw-len"); if (!row) return;
    const i = Number(row.dataset.i);
    if (e.shiftKey && W.anchor != null) {
      const [a, b] = [Math.min(W.anchor, i), Math.max(W.anchor, i)];
      if (!(e.ctrlKey || e.metaKey)) W.sel.clear();
      for (let k = a; k <= b; k++) W.sel.add(k);
    } else if (e.ctrlKey || e.metaKey) { W.sel.has(i) ? W.sel.delete(i) : W.sel.add(i); W.anchor = i; }
    else { if (W.sel.size === 1 && W.sel.has(i)) W.sel.clear(); else W.sel = new Set([i]); W.anchor = i; }
    render();
  });
  document.querySelectorAll("#swim-work [data-a]").forEach((b) => (b.onclick = () => action(b.dataset.a)));
  const sk = $("#sw-stroke"); const first = W.st.lengths[idx[0]]; if (first?.stroke) sk.value = first.stroke;
  $("#sw-pool").onchange = (e) => apply((s) => setPool(s, e.target.value));
  $("#sw-new").onchange = (e) => (W.markNew = e.target.checked);
  $("#sw-dl").onclick = () => {
    const bytes = writeFit(buildSwim(W.fit, W.st, { markNew: W.markNew }).list);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${W.name || "schwimmen"}_werkstatt.fit` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
}
