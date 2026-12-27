// Oberflaeche fuer den Baustein "Bereinigen": Puls-Aussetzer finden und Bereiche korrigieren.
import { mountLinkRow } from "../garmin-link.js";
import { expandZips } from "../zip.js";
import { t, getLang, onLang } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { cleanFromFit, applyOps, detect, stats, rangeOf, buildClean } from "./clean-edit.js";

const C = { fit: null, name: "", recs: null, t0: 0, t1: 0, ops: [], sel: null, hrMax: 0, markNew: true, setVal: "", drag: null };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const loc = () => (getLang() === "de" ? "de-AT" : "en-GB");
const clock = (s) => new Date(s * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const hms = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0");
};
const num = (v) => (v == null ? t("none") : String(v));
// Maximalpuls einmal eintragen, dann fuer die naechste Datei merken
const HRMAX_KEY = "fw-clean-hrMax";
const storedHrMax = () => { try { return Math.max(0, Math.min(240, Math.round(Number(localStorage.getItem(HRMAX_KEY)) || 0))); } catch { return 0; } };

export function initClean() {
  mountLinkRow("drop-clean", "fit");
  const el = $("#drop-clean"), input = $("input", el);
  const take = (f) => f && load(f);
  input.addEventListener("change", () => take(input.files[0]));
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); take(e.dataTransfer.files[0]); });
  onLang(() => C.recs && render());
  document.addEventListener("keydown", (e) => {
    if (!C.recs || $("#tab-clean").hidden || e.target.closest("input,select,textarea")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if (e.key === "Escape" && C.sel) { C.sel = null; render(); }
  });
}

async function load(file) {
  const err = $("#clean-error");
  err.hidden = true;
  try {
    file = (await expandZips([file]))[0];
    const fit = readFit(new Uint8Array(await file.arrayBuffer()));
    const c = cleanFromFit(fit);
    C.fit = fit; C.name = file.name.replace(/\.fit$/i, ""); C.recs = c.recs; C.t0 = c.t0; C.t1 = c.t1;
    C.ops = []; C.sel = null; C.hrMax = storedHrMax(); C.setVal = ""; C.drag = null;
    const st = $(".drop-state", $("#drop-clean")); st.removeAttribute("data-i18n");
    st.textContent = "✓ " + file.name; $("#drop-clean").classList.add("done");
    $("#clean-work").hidden = false;
    render();
  } catch (e) {
    const m = String(e?.message ?? e);
    err.textContent = m === "not-fit" ? t("errNotFit") : m === "zip" || m === "zip-no-fit" ? t("errZip") : m === "no-records" ? t("clErrNoRecords") : m === "no-time" ? t("clErrNoTime") : t("errGeneric", { m });
    err.hidden = false;
    $("#clean-work").hidden = true;
  }
}

// ---------------------------------------------------------------- Aenderungen

function push(op) { C.ops.push(op); render(); }
function undo() { if (C.ops.length) { C.ops.pop(); render(); } }
function reset() { if (C.ops.length) { C.ops = []; render(); } }
const selIdx = () => (C.sel ? rangeOf(C.recs, C.sel.a, C.sel.b) : null);

function doAction(a) {
  if (a === "clear") { C.sel = null; return render(); }
  const sr = selIdx();
  if (!sr) return;
  if (a === "invalid") push({ a: sr.a, b: sr.b, mode: "invalid" });
  else if (a === "interp") push({ a: sr.a, b: sr.b, mode: "interp" });
  else if (a === "set") {
    const v = Math.round(Number($("#cl-val").value));
    if (Number.isFinite(v) && v >= 30 && v <= 230) push({ a: sr.a, b: sr.b, mode: "set", value: v });
  }
}

function nudge(which, dt) {
  if (!C.sel) return;
  const s = { ...C.sel };
  if (which === "a") s.a = Math.max(C.t0, Math.min(s.b, s.a + dt));
  else s.b = Math.min(C.t1, Math.max(s.a, s.b + dt));
  C.sel = s;
  render();
}

// ---------------------------------------------------------------- Diagramm

const W = 1000, H = 240, X0 = 56, X1 = W - 8, Y0 = 8, Y1 = H - 24;

function chartSvg(recs, eff, findings, sel) {
  const t0 = C.t0, t1 = C.t1, span = t1 - t0 || 1;
  const X = (t) => X0 + ((t - t0) / span) * (X1 - X0);
  const vals = [...eff, ...recs.map((r) => r.hr)].filter((v) => v != null);
  let lo = 40, hi = 200;
  if (vals.length) {
    lo = Math.min(...vals); hi = Math.max(...vals);
    if (C.hrMax > 0) hi = Math.max(hi, C.hrMax);
    lo = Math.max(0, Math.floor((lo - 4) / 10) * 10);
    hi = Math.ceil((hi + 4) / 10) * 10;
    if (hi - lo < 20) hi = lo + 20;
  }
  const Y = (v) => Y1 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (Y1 - Y0);
  let svg = `<svg id="cl-svg" viewBox="0 0 ${W} ${H}" class="mu-svg cl-svg" role="img">`;
  // Zeit- und Wertgitter
  const step = span > 7200 ? 1800 : span > 3600 ? 900 : span > 1200 ? 300 : span > 300 ? 60 : span > 120 ? 30 : 10;
  for (let tt = Math.ceil(t0 / step) * step; tt <= t1; tt += step) {
    svg += `<line x1="${X(tt).toFixed(1)}" x2="${X(tt).toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#ece9e3"/>` +
      `<text x="${X(tt).toFixed(1)}" y="${H - 6}" font-size="11" fill="#646b73" text-anchor="middle">${new Date(tt * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", ...(step < 60 ? { second: "2-digit" } : {}) })}</text>`;
  }
  const ystep = [10, 20, 25, 50].find((s) => (hi - lo) / s <= 5) ?? 50;
  for (let v = Math.ceil(lo / ystep) * ystep; v <= hi; v += ystep) {
    svg += `<line x1="${X0}" x2="${X1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#ece9e3"/>` +
      `<text x="${X0 - 6}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="#646b73" text-anchor="end">${v}</text>`;
  }
  // Auffaelligkeiten und Auswahl
  for (const f of findings) {
    const a = X(f.t0), b = X(f.t1), w = Math.max(8, b - a), mid = (a + b) / 2;
    svg += `<rect x="${(mid - w / 2).toFixed(1)}" y="${Y0}" width="${w.toFixed(1)}" height="${Y1 - Y0}" fill="#e8741a" opacity=".13"/>`;
  }
  if (sel) {
    const a = X(sel.a), b = X(sel.b), w = Math.max(4, b - a), mid = (a + b) / 2;
    svg += `<rect x="${(mid - w / 2).toFixed(1)}" y="${Y0}" width="${w.toFixed(1)}" height="${Y1 - Y0}" fill="#1f6fd1" opacity=".18"/>` +
      `<line x1="${a.toFixed(1)}" x2="${a.toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#1f6fd1" stroke-width="1.5"/>` +
      `<line x1="${b.toFixed(1)}" x2="${b.toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#1f6fd1" stroke-width="1.5"/>`;
  }
  if (C.hrMax > 0) {
    svg += `<line x1="${X0}" x2="${X1}" y1="${Y(C.hrMax).toFixed(1)}" y2="${Y(C.hrMax).toFixed(1)}" stroke="#c0392b" stroke-width="1.2" stroke-dasharray="6 4"/>` +
      `<text x="${X1 - 4}" y="${(Y(C.hrMax) - 4).toFixed(1)}" font-size="10" fill="#c0392b" text-anchor="end">${esc(t("clMaxHr"))} ${C.hrMax}</text>`;
  }
  // Linien: aufgezeichnet (gestrichelt) und wirksam (durchgezogen)
  const path = (get) => {
    let d = "", prev = null;
    for (let i = 0; i < recs.length; i++) {
      const v = get(i);
      if (v == null) { prev = null; continue; }
      const tt = recs[i].t;
      d += (prev == null || tt - prev > 30 ? "M" : "L") + X(tt).toFixed(1) + " " + Y(v).toFixed(1);
      prev = tt;
    }
    return d;
  };
  const dOrig = path((i) => recs[i].hr), dEff = path((i) => eff[i]);
  if (dOrig) svg += `<path d="${dOrig}" fill="none" stroke="#c0392b" stroke-width="1.1" stroke-dasharray="3 3" opacity=".55" stroke-linejoin="round"/>`;
  if (dEff) svg += `<path d="${dEff}" fill="none" stroke="#1f6fd1" stroke-width="1.8" stroke-linejoin="round"/>`;
  // Ziehen mit der Maus
  svg += `<rect id="cl-drag" x="${X0}" y="${Y0}" width="0" height="${Y1 - Y0}" fill="#1f6fd1" opacity=".28" visibility="hidden" pointer-events="none"/>` +
    `<text id="cl-draglab" x="${X0}" y="${Y0 + 12}" font-size="12" font-weight="600" fill="#1f6fd1" pointer-events="none"></text>`;
  return svg + "</svg>";
}

function bindChart() {
  const svg = $("#cl-svg");
  if (!svg) return;
  const tx = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    return C.t0 + ((Math.min(X1, Math.max(X0, px)) - X0) / (X1 - X0)) * (C.t1 - C.t0);
  };
  svg.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    try { svg.setPointerCapture?.(e.pointerId); } catch { /* aeltere Browser / synthetische Ereignisse */ }
    C.drag = { t0: tx(e.clientX) };
  });
  svg.addEventListener("pointermove", (e) => {
    if (!C.drag) return;
    const a = Math.min(C.drag.t0, tx(e.clientX)), b = Math.max(C.drag.t0, tx(e.clientX));
    const rect = $("#cl-drag"), lab = $("#cl-draglab");
    const X = (t) => X0 + ((t - C.t0) / ((C.t1 - C.t0) || 1)) * (X1 - X0);
    if (rect) { rect.setAttribute("x", X(a).toFixed(1)); rect.setAttribute("width", Math.max(0.5, X(b) - X(a)).toFixed(1)); rect.setAttribute("visibility", "visible"); }
    if (lab) { lab.textContent = `${clock(a)} – ${clock(b)}`; lab.setAttribute("x", Math.min(X1 - 170, X(a) + 4).toFixed(1)); }
  });
  svg.addEventListener("pointerup", (e) => {
    if (!C.drag) return;
    const tEnd = tx(e.clientX);
    const a = Math.min(C.drag.t0, tEnd), b = Math.max(C.drag.t0, tEnd);
    C.drag = null;
    C.sel = b - a >= 1 ? { a: Math.round(a), b: Math.round(b) } : null;
    render();
  });
  svg.addEventListener("pointercancel", () => { if (C.drag) { C.drag = null; render(); } });
}

// ---------------------------------------------------------------- Darstellung

function render() {
  const recs = C.recs;
  const eff = applyOps(recs, C.ops);
  const findings = detect(recs, eff, { hrMax: C.hrMax });
  const before = stats(recs, recs.map((r) => r.hr));
  const after = stats(recs, eff);
  const s0 = C.fit.by.sessionMesgs?.[0] ?? {};
  const sr = selIdx();
  const date = s0.startTime ? new Date(s0.startTime).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" }) : t("none");
  const tiles = [
    [t("clDate"), esc(date)],
    [t("clTime"), s0.totalTimerTime != null ? hms(s0.totalTimerTime) : t("none")],
    [t("avgHr"), num(after.avg)],
    [t("clMax"), num(after.max)],
    [t("clSamples"), `${after.n} / ${recs.length}`],
    [t("clFindings"), String(findings.length)],
  ];

  const selTxt = sr
    ? `${clock(recs[sr.a].t)}–${clock(recs[sr.b].t)} · ${hms(Math.max(1, recs[sr.b].t - recs[sr.a].t + 1))} · ${sr.b - sr.a + 1} ${esc(t("clSamples"))}` +
      (recs[sr.a].d != null && recs[sr.b].d != null ? ` · km ${(recs[sr.a].d / 1000).toFixed(2)}–${(recs[sr.b].d / 1000).toFixed(2)}` : "")
    : esc(t("clNoSel"));

  const findHtml = findings.map((f, k) => {
    const vals = eff.slice(f.a, f.b + 1);
    const seq = vals.length <= 8 ? vals.join(" → ") + " bpm" : `${f.min}–${f.max} bpm`;
    const durTxt = hms(Math.max(1, Math.round(f.t1 - f.t0 + 1)));
    const actTxt = f.action === "interp" ? t("clAct_interp") : t("clAct_invalid");
    return `<div class="seg-row cl-find">
      <div class="seg-head">
        <span class="badge warn">${esc(t("clKind_" + f.kind))}</span>
        <span class="meta">${clock(f.t0)}–${clock(f.t1)} · ${durTxt} · ${f.n} ${esc(t("clSamples"))}</span>
        <span class="vals">${esc(seq)}</span>
        <span class="cl-btns">
          <button class="btn2" data-apply="${k}">${esc(actTxt)}</button>
          <button class="btn2" data-select="${k}">${esc(t("clSelect"))}</button>
        </span>
      </div>
    </div>`;
  }).join("");

  const opsHtml = C.ops.length
    ? `<ul class="cl-ops">${C.ops.map((op, i) => {
        const a = recs[Math.max(0, Math.min(recs.length - 1, op.a))], b = recs[Math.min(recs.length - 1, op.b)];
        const label = op.mode === "invalid" ? t("clOp_invalid") : op.mode === "interp" ? t("clOp_interp") : t("clOp_set", { v: op.value });
        return `<li><span>${clock(a.t)}–${clock(b.t)} · ${esc(label)}</span><button class="mini" data-unop="${i}" title="${esc(t("clRemove"))}">✕</button></li>`;
      }).join("")}</ul>`
    : `<p class="note">${esc(t("clNoApplied"))}</p>`;

  const nudgeRow = (which) => `<div class="sw-row"><small class="cl-lbl">${esc(t(which === "a" ? "clStart" : "clEnd"))}</small>${
    [-10, -1, 1, 10].map((d) => `<button class="btn2" data-nudge="${which}:${d}">${d > 0 ? "+" : "−"}${Math.abs(d)} s</button>`).join("")}</div>`;

  $("#clean-work").innerHTML = `
    <div class="card"><div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><small>${esc(k)}</small><b>${v}</b></div>`).join("")}</div></div>
    <div class="sw-grid">
      <div class="cl-main">
        <div class="card">
          <h2>${esc(t("hr"))}</h2>
          <div class="legend">
            <span><i style="background:#1f6fd1"></i>${esc(t("clNow"))}</span>
            <span><i style="background:#c0392b;opacity:.55"></i>${esc(t("clOrig"))}</span>
            <span><i style="background:#e8741a;opacity:.4"></i>${esc(t("clFindingLegend"))}</span>
          </div>
          <div class="cl-chart">${chartSvg(recs, eff, findings, C.sel)}</div>
          <p class="hint">${esc(t("clHint"))}</p>
        </div>
        <div class="card">
          <h2>${esc(t("clFindings"))}</h2>
          ${findings.length ? `<div class="seglist">${findHtml}</div>` : `<p class="note">${esc(t("clNoFindings"))}</p>`}
        </div>
      </div>
      <div class="sw-side">
        <div class="card sw-tools">
          <h3>${esc(t("clSelection"))}</h3>
          <p class="sw-selinfo">${selTxt}</p>
          <div class="sw-row">
            <button class="btn2" data-a="invalid" ${sr ? "" : "disabled"}>✕ ${esc(t("clInvalid"))}</button>
            <button class="btn2" data-a="interp" ${sr ? "" : "disabled"}>〜 ${esc(t("clInterp"))}</button>
          </div>
          <div class="sw-row">
            <input id="cl-val" type="number" min="30" max="230" step="1" placeholder="bpm" value="${esc(C.setVal)}">
            <button class="btn2" data-a="set" ${sr ? "" : "disabled"}>${esc(t("clSetValue"))}</button>
          </div>
          ${sr ? nudgeRow("a") + nudgeRow("b") : ""}
          <div class="sw-row"><button class="btn2" data-a="clear" ${sr ? "" : "disabled"}>${esc(t("swClearSel"))}</button></div>
          <div class="sw-row"><label for="cl-max">${esc(t("clMaxHr"))}</label>
            <input id="cl-max" type="number" min="0" max="240" step="1" value="${C.hrMax}"> <span>bpm</span></div>
          <p class="note" style="margin:0">${esc(t("clMaxHrHint"))}</p>
        </div>
        <div class="card sw-tools">
          <h3>${esc(t("clApplied"))}</h3>
          ${opsHtml}
          <div class="sw-row">
            <button class="btn2" id="cl-undo" ${C.ops.length ? "" : "disabled"}>↶ ${esc(t("swUndo"))}</button>
            <button class="btn2" id="cl-reset" ${C.ops.length ? "" : "disabled"}>${esc(t("swReset"))}</button>
          </div>
        </div>
        <div class="card">
          <h3>${esc(t("result"))}</h3>
          <table class="res">
            <tr><th></th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th></tr>
            <tr><td>${esc(t("avgHr"))}</td><td>${num(before.avg)}</td><td class="new">${num(after.avg)}</td></tr>
            <tr><td>${esc(t("clMax"))}</td><td>${num(before.max)}</td><td class="new">${num(after.max)}</td></tr>
            <tr><td>${esc(t("clValid"))}</td><td>${before.n}</td><td class="new">${after.n}</td></tr>
          </table>
          <label class="opt"><input type="checkbox" id="cl-new" ${C.markNew ? "checked" : ""}> ${esc(t("optNew"))}</label>
          <p><button class="btn" id="cl-dl" ${C.ops.length ? "" : "disabled"}>⬇ ${esc(t("download"))}</button></p>
          <ol class="howto"><li>${esc(t("howto1"))}</li><li>${esc(t("howto2"))}</li><li>${esc(t("howto3"))}</li></ol>
          <p class="note">${esc(t("clNote"))}</p>
        </div>
      </div>
    </div>`;

  // Ereignisse
  document.querySelectorAll("#clean-work [data-apply]").forEach((b) => (b.onclick = () => {
    const f = findings[Number(b.dataset.apply)];
    push({ a: f.a, b: f.b, mode: f.action });
  }));
  document.querySelectorAll("#clean-work [data-select]").forEach((b) => (b.onclick = () => {
    const f = findings[Number(b.dataset.select)];
    C.sel = { a: f.t0, b: f.t1 };
    render();
  }));
  document.querySelectorAll("#clean-work [data-a]").forEach((b) => (b.onclick = () => doAction(b.dataset.a)));
  document.querySelectorAll("#clean-work [data-nudge]").forEach((b) => (b.onclick = () => {
    const [w, d] = b.dataset.nudge.split(":");
    nudge(w, Number(d));
  }));
  document.querySelectorAll("#clean-work [data-unop]").forEach((b) => (b.onclick = () => {
    C.ops.splice(Number(b.dataset.unop), 1);
    render();
  }));
  const val = $("#cl-val");
  if (val) val.oninput = (e) => (C.setVal = e.target.value);
  const mx = $("#cl-max");
  if (mx) mx.onchange = (e) => {
    C.hrMax = Math.max(0, Math.min(240, Math.round(Number(e.target.value) || 0)));
    try { localStorage.setItem(HRMAX_KEY, String(C.hrMax)); } catch { /* Speicher gesperrt */ }
    render();
  };
  $("#cl-new").onchange = (e) => (C.markNew = e.target.checked);
  $("#cl-undo").onclick = undo;
  $("#cl-reset").onclick = reset;
  $("#cl-dl").onclick = download;
  bindChart();
}

function download() {
  const eff = applyOps(C.recs, C.ops);
  const bytes = writeFit(buildClean(C.fit, C.recs, eff, { markNew: C.markNew }).list);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${C.name || "aktivitaet"}_werkstatt.fit` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
