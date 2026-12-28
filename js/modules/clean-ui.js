// Oberflaeche fuer den Baustein "Bereinigen": Puls-Aussetzer finden und Bereiche korrigieren.
import { mountLinkRow } from "../garmin-link.js";
import { expandZips } from "../zip.js";
import { t, getLang, onLang } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { cleanFromFit, applyOps, detect, stats, rangeOf, buildClean, axisFromRecs, CHANNELS, CHANNEL_ORDER } from "./clean-edit.js";

const C = { fit: null, name: "", recs: null, t0: 0, t1: 0, ops: [], sel: null, hrMax: 0, markNew: true, setVal: "", drag: null, view: null, dragView: false, compress: true, disp: null, dispGaps: [], dispSegs: [], channel: "hr", avail: ["hr"], sport: "" };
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
// Geschwindigkeit: bei Laeufen in Tempo (min/km), sonst km/h
const isPace = (c = C.channel) => c === "spd" && C.sport === "running";
const paceStr = (sec) => {
  if (!(sec > 0) || !Number.isFinite(sec)) return "–";
  let m = Math.floor(sec / 60), s = Math.round(sec % 60);
  if (s === 60) { m++; s = 0; }
  return m + ":" + String(s).padStart(2, "0");
};
const spdShort = (v) => (v == null ? "–" : isPace() ? (v > 0.5 ? paceStr(3600 / v) : "–") : v.toFixed(1));
const spdTxt = (v) => (v == null ? t("none") : isPace() ? spdShort(v) + " /km" : v.toFixed(1) + " km/h");
const valTxt = (v, c = C.channel) => (c === "spd" ? spdTxt(v) : c === "d" ? (v == null ? t("none") : (v / 1000).toFixed(2) + " km") : num(v));
const chLabel = (c) => t(c === "spd" && C.sport === "running" ? "clChPace" : "clCh_" + c);
const chAvgLabel = (c) => t(c === "spd" && C.sport === "running" ? "clChAvgPace" : "clChAvg_" + c);
const chMaxLabel = (c) => t(c === "spd" && C.sport === "running" ? "clChMaxPace" : "clChMax_" + c);
// Maximalpuls einmal eintragen, dann fuer die naechste Datei merken
const HRMAX_KEY = "fw-clean-hrMax";
const storedHrMax = () => { try { return Math.max(0, Math.min(240, Math.round(Number(localStorage.getItem(HRMAX_KEY)) || 0))); } catch { return 0; } };
// Auffaelligkeiten haengen nur an Werten/Korrekturen/Maximalpuls, nicht am Ausschnitt oder der Auswahl
let findCache = null;
// Pausen ausblenden: einmal gewaehlte Einstellung merken
const COMPRESS_KEY = "fw-clean-compress";
const storedCompress = () => { try { return localStorage.getItem(COMPRESS_KEY) !== "0"; } catch { return true; } };
// Anzeige-Achse neu bauen (Pausen zusammenziehen oder nicht)
function buildAxis() {
  const ax = axisFromRecs(C.recs, { compress: C.compress });
  C.disp = ax.disp; C.dispGaps = ax.gaps; C.dispSegs = ax.segs;
}
// Kanaele, die in der Datei wirklich Daten haben (fuer Leistung/Kadenz mindestens 20 Werte)
function channelsOf(recs) {
  const out = [];
  for (const ch of CHANNEL_ORDER) {
    const k = CHANNELS[ch].key;
    let n = 0;
    for (const r of recs) if (r[k] != null) n++;
    if (ch === "hr" ? n > 0 : n >= 20) out.push(ch);
  }
  return out.length ? out : ["hr"];
}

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
    C.ops = []; C.sel = null; C.hrMax = storedHrMax(); C.setVal = ""; C.drag = null; C.view = null; C.dragView = false;
    findCache = null;
    C.compress = storedCompress();
    buildAxis();
    C.avail = channelsOf(C.recs);
    C.channel = C.avail[0];
    C.sport = String(fit.by.sessionMesgs?.[0]?.sport ?? "").toLowerCase();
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
const selIdx = () => (C.sel ? rangeOf(C.disp, C.sel.a, C.sel.b) : null);

function doAction(a) {
  if (a === "clear") { C.sel = null; return render(); }
  const sr = selIdx();
  if (!sr) return;
  const spec = CHANNELS[C.channel];
  const op = { ch: C.channel, a: sr.a, b: sr.b, mode: a };
  // Aktion "glätten" (nur Hoehe): gleitender Mittelwert 15 s ueber den gewählten Bereich
  if (a === "smooth") { if (spec.smooth) push({ ch: C.channel, a: sr.a, b: sr.b, mode: "smooth", win: 15 }); return; }
  if (a === "invalid" || a === "interp") push(op);
  else if (a === "set") {
    const raw = String($("#cl-val").value).trim();
    if (!raw) return;
    let v = Number(raw);
    // Tempo-Eingabe wie 5:30 (min/km) wird in km/h umgerechnet
    if (spec.key === "spd" && raw.includes(":")) {
      const [m, s] = raw.split(":").map(Number);
      const sec = m * 60 + s;
      if (sec > 0) v = 3600 / sec;
    }
    v = spec.key === "spd" ? Math.round(v * 10) / 10 : Math.round(v);
    if (spec.key === "d") v = Math.round(v * 100) / 100 * 1000; // Eingabe in km, intern Meter
    if (Number.isFinite(v) && v >= spec.min && v <= spec.max) push({ ...op, mode: "set", value: v });
  }
}

function nudge(which, dt) {
  if (!C.sel) return;
  const [A0, A1] = axisRange();
  const s = { ...C.sel };
  if (which === "a") s.a = Math.max(A0, Math.min(s.b, s.a + dt));
  else s.b = Math.min(A1, Math.max(s.a, s.b + dt));
  C.sel = s;
  render();
}

// ---------------------------------------------------------------- Ausschnitt (Zoom)

/** Ausschnitt setzen (a..b in Anzeige-Sekunden); zu nah am Ganzen = wieder alles zeigen. */
function setView(a, b) {
  const [A0, A1] = axisRange();
  const full = A1 - A0 || 1;
  const minSpan = Math.min(full, 20);
  const s = Math.max(minSpan, Math.min(full, b - a));
  if (s >= full * 0.999) { C.view = null; return render(); }
  const na = Math.max(A0, Math.min(A1 - s, a));
  C.view = { a: na, b: na + s };
  render();
}

/** Um t herum zoomen: factor < 1 hinein, > 1 hinaus. */
function zoomAt(t, factor) {
  const [A0, A1] = axisRange();
  const [a, b] = viewRange();
  const full = A1 - A0 || 1;
  const span = b - a;
  const minSpan = Math.min(full, 20);
  const ns = Math.max(minSpan, Math.min(full, span * factor));
  if (ns >= full * 0.999) { C.view = null; return render(); }
  const f = (t - a) / span;
  const na = Math.max(A0, Math.min(A1 - ns, t - f * ns));
  C.view = { a: na, b: na + ns };
  render();
}

function zoomAction(z) {
  if (z === "all") { C.view = null; return render(); }
  if (z === "sel") {
    if (!C.sel) return;
    const pad = Math.max(5, (C.sel.b - C.sel.a) * 0.1);
    return setView(C.sel.a - pad, C.sel.b + pad);
  }
  const [a, b] = viewRange();
  zoomAt((a + b) / 2, z === "in" ? 1 / 1.7 : 1.7);
}

// Verschieben mit der Uebersichts-Leiste (gedrosselt, damit das Neuzeichnen mitkommt)
let panTimer = null;
function panTo(t) {
  if (!C.view) return;
  const [A0, A1] = axisRange();
  const span = C.view.b - C.view.a;
  const mid = Math.max(A0 + span / 2, Math.min(A1 - span / 2, t));
  const na = mid - span / 2;
  if (Math.abs(na - C.view.a) < 1e-6) return;
  C.view = { a: na, b: na + span };
  if (panTimer) return;
  panTimer = setTimeout(() => { panTimer = null; render(); }, 40);
}

// ---------------------------------------------------------------- Diagramm

const W = 1000, H = 240, X0 = 56, X1 = W - 8, Y0 = 8, Y1 = H - 24;
// Anzeige-Bereich: Anfang und Ende der Achse (bei ausgeblendeten Pausen kuerzer als die Uhrzeit)
const axisRange = () => [C.disp[0].t, C.disp[C.disp.length - 1].t];
const viewRange = () => (C.view ? [C.view.a, C.view.b] : axisRange());
// Anzeigezeit -> echte Uhrzeit (nur bei ausgeblendeten Pausen noetig)
function axisReal(t) {
  if (!C.compress) return t;
  let s = C.dispSegs[0];
  for (const x of C.dispSegs) { if (t >= x.d0 - 0.5) s = x; else break; }
  return s.r0 + Math.min(s.len, Math.max(0, t - s.d0));
}
const viewSpan = () => { const [a, b] = viewRange(); return b - a || 1; };
const xOf = (t) => X0 + ((t - viewRange()[0]) / viewSpan()) * (X1 - X0);

function chartSvg(recs, eff, findings, sel, spec) {
  const [vt0, vt1] = viewRange(), span = viewSpan();
  const X = (t) => X0 + ((t - vt0) / span) * (X1 - X0);
  // sichtbare Messpunkte, mit je einem Nachbarn fuer den Linienanschluss am Rand
  let ia = 0, ib = recs.length - 1;
  if (C.view) {
    let a = recs.findIndex((r) => r.t >= vt0);
    if (a < 0) a = recs.length - 1;
    let b = a;
    for (let i = recs.length - 1; i >= 0; i--) if (recs[i].t <= vt1) { b = i; break; }
    ia = Math.max(0, a - 1); ib = Math.min(recs.length - 1, b + 1);
  }
  const key = spec.key;
  const vals = [];
  for (let i = ia; i <= ib; i++) {
    if (eff[i] != null) vals.push(eff[i]);
    if (recs[i][key] != null) vals.push(recs[i][key]);
  }
  if (!vals.length) for (let i = 0; i < recs.length; i++) { if (eff[i] != null) vals.push(eff[i]); if (recs[i][key] != null) vals.push(recs[i][key]); }
  let lo = spec.def[0], hi = spec.def[1];
  if (vals.length) {
    lo = Math.min(...vals); hi = Math.max(...vals);
    if (spec.high && C.hrMax > 0) hi = Math.max(hi, C.hrMax);
    lo = Math.max(0, Math.floor((lo - 4) / 10) * 10);
    hi = Math.ceil((hi + 4) / 10) * 10;
    if (hi - lo < 20) hi = lo + 20;
  }
  const Y = (v) => Y1 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (Y1 - Y0);
  let svg = `<svg id="cl-svg" viewBox="0 0 ${W} ${H}" class="mu-svg cl-svg" role="img">` +
    `<defs><clipPath id="cl-clip"><rect x="${X0}" y="${Y0}" width="${X1 - X0}" height="${Y1 - Y0}"/></clipPath></defs>`;
  // Zeitgitter: je Abschnitt an der echten Uhrzeit ausgerichtet (Pausen bleiben aussen vor)
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => span / s <= 8) ?? 3600;
  for (const sg of C.dispSegs) {
    const a = Math.max(vt0, sg.d0), b = Math.min(vt1, sg.d0 + sg.len);
    if (b <= a) continue;
    const ra = sg.r0 + (a - sg.d0), rb = sg.r0 + (b - sg.d0);
    for (let rt = Math.ceil(ra / step) * step; rt <= rb; rt += step) {
      const x = X(sg.d0 + (rt - sg.r0)).toFixed(1);
      svg += `<line x1="${x}" x2="${x}" y1="${Y0}" y2="${Y1}" stroke="#ece9e3"/>` +
        `<text x="${x}" y="${H - 6}" font-size="11" fill="#646b73" text-anchor="middle">${new Date(rt * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", ...(step < 60 ? { second: "2-digit" } : {}) })}</text>`;
    }
  }
  const ystep = [10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].find((s) => (hi - lo) / s <= 5) ?? 20000;
  const yLbl = spec.key === "d" ? (v) => (v / 1000).toFixed(1) : (v) => v; // Distanz in km an der Achse
  for (let v = Math.ceil(lo / ystep) * ystep; v <= hi; v += ystep) {
    svg += `<line x1="${X0}" x2="${X1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#ece9e3"/>` +
      `<text x="${X0 - 6}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="#646b73" text-anchor="end">${yLbl(v)}</text>`;
  }
  svg += `<g clip-path="url(#cl-clip)">`;
  // Pausen: markieren, wie lang die Luecke war (bei "Pausen ausblenden" nur ein schmaler Streifen)
  for (const g of C.dispGaps) {
    if (g.d1 < vt0 || g.d0 > vt1) continue;
    const gx0 = Math.max(X0, X(g.d0)), gx1 = Math.min(X1, X(g.d1));
    const w = gx1 - gx0;
    if (w < 0.4) continue;
    svg += `<rect x="${gx0.toFixed(1)}" y="${Y0}" width="${w.toFixed(1)}" height="${Y1 - Y0}" fill="#d5dae1" opacity=".6"/>`;
    if (w > 10) {
      const mid = (gx0 + gx1) / 2;
      svg += `<text x="${mid.toFixed(1)}" y="${Y0 + 15}" font-size="11" fill="#646b73" text-anchor="middle">⏸</text>`;
      if (w > 54) svg += `<text x="${mid.toFixed(1)}" y="${Y0 + 28}" font-size="10" fill="#646b73" text-anchor="middle">${esc(hms(g.dur))}</text>`;
    }
  }
  // Auffaelligkeiten und Auswahl
  for (const f of findings) {
    const a = X(recs[f.a].t), b = X(recs[f.b].t), w = Math.max(8, b - a), mid = (a + b) / 2;
    svg += `<rect x="${(mid - w / 2).toFixed(1)}" y="${Y0}" width="${w.toFixed(1)}" height="${Y1 - Y0}" fill="#e8741a" opacity=".13"/>`;
  }
  if (sel) {
    const a = X(sel.a), b = X(sel.b), w = Math.max(4, b - a), mid = (a + b) / 2;
    svg += `<rect x="${(mid - w / 2).toFixed(1)}" y="${Y0}" width="${w.toFixed(1)}" height="${Y1 - Y0}" fill="#1f6fd1" opacity=".18"/>` +
      `<line x1="${a.toFixed(1)}" x2="${a.toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#1f6fd1" stroke-width="1.5"/>` +
      `<line x1="${b.toFixed(1)}" x2="${b.toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#1f6fd1" stroke-width="1.5"/>`;
  }
  if (spec.high && C.hrMax > 0) {
    svg += `<line x1="${X0}" x2="${X1}" y1="${Y(C.hrMax).toFixed(1)}" y2="${Y(C.hrMax).toFixed(1)}" stroke="#c0392b" stroke-width="1.2" stroke-dasharray="6 4"/>` +
      `<text x="${X1 - 4}" y="${(Y(C.hrMax) - 4).toFixed(1)}" font-size="10" fill="#c0392b" text-anchor="end">${esc(t("clMaxHr"))} ${C.hrMax}</text>`;
  }
  // Linien: aufgezeichnet (gestrichelt) und wirksam (durchgezogen)
  const path = (get) => {
    let d = "", prev = null;
    for (let i = ia; i <= ib; i++) {
      const v = get(i);
      if (v == null) { prev = null; continue; }
      const tt = recs[i].t;
      d += (prev == null || recs[i].br === true || (recs[i].br == null && tt - prev > 30) ? "M" : "L") + X(tt).toFixed(1) + " " + Y(v).toFixed(1);
      prev = tt;
    }
    return d;
  };
  const dOrig = path((i) => recs[i][key]), dEff = path((i) => eff[i]);
  if (dOrig) svg += `<path d="${dOrig}" fill="none" stroke="#c0392b" stroke-width="1.1" stroke-dasharray="3 3" opacity=".55" stroke-linejoin="round"/>`;
  if (dEff) svg += `<path d="${dEff}" fill="none" stroke="#1f6fd1" stroke-width="1.8" stroke-linejoin="round"/>`;
  svg += `</g>`;
  // Ziehen mit der Maus
  svg += `<rect id="cl-drag" x="${X0}" y="${Y0}" width="0" height="${Y1 - Y0}" fill="#1f6fd1" opacity=".28" visibility="hidden" pointer-events="none"/>` +
    `<text id="cl-draglab" x="${X0}" y="${Y0 + 12}" font-size="12" font-weight="600" fill="#1f6fd1" pointer-events="none"></text>`;
  return svg + "</svg>";
}

/** Kleine Uebersicht des ganzen Verlaufs mit dem sichtbaren Ausschnitt; Klick/Ziehen verschiebt ihn. */
function overviewSvg(recs, eff) {
  const H0 = 46, oy0 = 5, oy1 = H0 - 5;
  const [A0, A1] = axisRange();
  const full = A1 - A0 || 1;
  const X = (t) => X0 + ((t - A0) / full) * (X1 - X0);
  const [va, vb] = viewRange();
  const vals = eff.filter((v) => v != null);
  let lo = 40, hi = 200;
  if (vals.length) { lo = Math.min(...vals); hi = Math.max(...vals); }
  if (hi - lo < 10) hi = lo + 10;
  const Y = (v) => oy1 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (oy1 - oy0);
  const stepN = Math.max(1, Math.ceil(recs.length / 600));
  let d = "", prev = null;
  for (let i = 0; i < recs.length; i += stepN) {
    const v = eff[i];
    if (v == null) { prev = null; continue; }
    const tt = recs[i].t;
    d += (prev == null || recs[i].br === true || tt - prev > Math.max(30, stepN * 4) ? "M" : "L") + X(tt).toFixed(1) + " " + Y(v).toFixed(1);
    prev = tt;
  }
  const va2 = X(va), vb2 = X(vb);
  return `<svg id="cl-over" viewBox="0 0 ${W} ${H0}" class="cl-over" role="img" aria-label="${esc(t("clZoomAll"))}">` +
    `<rect x="${X0}" y="${oy0}" width="${X1 - X0}" height="${oy1 - oy0}" fill="#f4f2ee" rx="3"/>` +
    `<path d="${d}" fill="none" stroke="#9bb1cc" stroke-width="1" stroke-linejoin="round"/>` +
    `<rect x="${va2.toFixed(1)}" y="${oy0}" width="${Math.max(2, vb2 - va2).toFixed(1)}" height="${oy1 - oy0}" fill="#1f6fd1" fill-opacity=".14" stroke="#1f6fd1" stroke-width="1"/>` +
    `</svg>`;
}

function bindChart() {
  const svg = $("#cl-svg");
  if (!svg) return;
  const tx = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const [vt0] = viewRange();
    return vt0 + ((Math.min(X1, Math.max(X0, px)) - X0) / (X1 - X0)) * viewSpan();
  };
  // Mausrad zoomt um den Mauszeiger, Doppelklick zeigt wieder alles (bzw. zoomt hinein)
  svg.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(tx(e.clientX), e.deltaY < 0 ? 1 / 1.35 : 1.35); }, { passive: false });
  svg.addEventListener("dblclick", (e) => { e.preventDefault(); if (C.view) { C.view = null; render(); } else zoomAt(tx(e.clientX), 0.5); });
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
    if (rect) { rect.setAttribute("x", xOf(a).toFixed(1)); rect.setAttribute("width", Math.max(0.5, xOf(b) - xOf(a)).toFixed(1)); rect.setAttribute("visibility", "visible"); }
    if (lab) { lab.textContent = `${clock(a)} – ${clock(b)}`; lab.setAttribute("x", Math.min(X1 - 170, xOf(a) + 4).toFixed(1)); }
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
  // Uebersichts-Leiste: Klick oder Ziehen verschiebt den Ausschnitt
  const ov = $("#cl-over");
  if (ov) {
    const txo = (clientX) => {
      const r = ov.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      const [A0, A1] = axisRange();
      return A0 + f * (A1 - A0);
    };
    const pan = (e) => { if (C.view) panTo(txo(e.clientX)); };
    ov.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      C.dragView = true;
      try { ov.setPointerCapture?.(e.pointerId); } catch { /* egal */ }
      pan(e);
    });
    ov.addEventListener("pointermove", (e) => { if (C.dragView && e.buttons) pan(e); else if (C.dragView) C.dragView = false; });
    ov.addEventListener("pointerup", () => { if (C.dragView) { C.dragView = false; render(); } });
    ov.addEventListener("pointercancel", () => { C.dragView = false; });
  }
}

// ---------------------------------------------------------------- Darstellung

function findingsFor(recs, eff) {
  const key = `${C.channel}|${C.hrMax}|` + C.ops.map((o) => `${o.ch ?? "hr"}:${o.a}:${o.b}:${o.mode}:${o.value ?? ""}`).join(",");
  if (findCache && findCache.key === key && findCache.recs === recs) return findCache.list;
  const list = detect(recs, eff, { hrMax: C.hrMax, ch: C.channel });
  findCache = { key, recs, list };
  return list;
}

function render() {
  const recs = C.recs;
  const ch = C.channel, spec = CHANNELS[ch] ?? CHANNELS.hr;
  const eff = applyOps(recs, C.ops, ch);
  const findings = findingsFor(recs, eff);
  const before = stats(recs, recs.map((r) => r[spec.key] ?? null));
  const after = stats(recs, eff);
  const s0 = C.fit.by.sessionMesgs?.[0] ?? {};
  const sr = selIdx();
  const pauseTot = C.dispGaps.reduce((n, g) => n + g.dur, 0);
  const date = s0.startTime ? new Date(s0.startTime).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" }) : t("none");
  const tiles = [
    [t("clDate"), esc(date)],
    [t("clTime"), s0.totalTimerTime != null ? hms(s0.totalTimerTime) : t("none")],
    [chAvgLabel(ch), valTxt(after.avg)],
    [chMaxLabel(ch), valTxt(after.max)],
    [t("clSamples"), `${after.n} / ${recs.length}`],
    [t("clFindings"), String(findings.length)],
  ];

  const selTxt = sr
    ? `${clock(recs[sr.a].t)}–${clock(recs[sr.b].t)} · ${hms(Math.max(1, recs[sr.b].t - recs[sr.a].t + 1))} · ${sr.b - sr.a + 1} ${esc(t("clSamples"))}` +
      (recs[sr.a].d != null && recs[sr.b].d != null ? ` · km ${(recs[sr.a].d / 1000).toFixed(2)}–${(recs[sr.b].d / 1000).toFixed(2)}` : "")
    : esc(t("clNoSel"));

  const findHtml = findings.map((f, k) => {
    const vals = eff.slice(f.a, f.b + 1);
    const unitTxt = ch === "spd" ? (isPace() ? "/km" : "km/h") : spec.unit;
    const vshort = (v) => (ch === "spd" ? spdShort(v) : ch === "d" ? (v / 1000).toFixed(2) : v);
    const seq = vals.length <= 8 ? vals.map(vshort).join(" → ") + " " + unitTxt : `${vshort(f.min)}–${vshort(f.max)} ${unitTxt}`;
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
        const label = op.mode === "invalid" ? t("clOp_invalid") : op.mode === "interp" ? t("clOp_interp") : op.mode === "smooth" ? t("clOp_smooth") : t("clOp_set", { v: valTxt(op.value, op.ch ?? "hr") });
        return `<li><span><i class="cl-opch">${esc(chLabel(op.ch ?? "hr"))}</i> ${clock(a.t)}–${clock(b.t)} · ${esc(label)}</span><button class="mini" data-unop="${i}" title="${esc(t("clRemove"))}">✕</button></li>`;
      }).join("")}</ul>`
    : `<p class="note">${esc(t("clNoApplied"))}</p>`;

  const nudgeRow = (which) => `<div class="sw-row"><small class="cl-lbl">${esc(t(which === "a" ? "clStart" : "clEnd"))}</small>${
    [-10, -1, 1, 10].map((d) => `<button class="btn2" data-nudge="${which}:${d}">${d > 0 ? "+" : "−"}${Math.abs(d)} s</button>`).join("")}</div>`;

  $("#clean-work").innerHTML = `
    <div class="card"><div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><small>${esc(k)}</small><b>${v}</b></div>`).join("")}</div></div>
    <div class="sw-grid">
      <div class="cl-main">
        <div class="card">
          <h2>${esc(chLabel(ch))}</h2>
          ${C.avail.length > 1 ? `<div class="cl-chans">${C.avail.map((c) => `<button class="cl-chan${c === ch ? " on" : ""}" data-ch="${c}">${esc(chLabel(c))}</button>`).join("")}</div>` : ""}
          <div class="legend">
            <span><i style="background:#1f6fd1"></i>${esc(t("clNow"))}</span>
            <span><i style="background:#c0392b;opacity:.55"></i>${esc(t("clOrig"))}</span>
            <span><i style="background:#e8741a;opacity:.4"></i>${esc(t("clFindingLegend"))}</span>
          </div>
          <div class="cl-chart">${chartSvg(C.disp, eff, findings, C.sel, spec)}${overviewSvg(C.disp, eff)}</div>
          <div class="cl-zoom">
            <button class="btn2" data-zoom="out" title="${esc(t("clZoomOutT"))}">−</button>
            <button class="btn2" data-zoom="in" title="${esc(t("clZoomInT"))}">+</button>
            <button class="btn2" data-zoom="all" ${C.view ? "" : "disabled"}>${esc(t("clZoomAll"))}</button>
            <button class="btn2" data-zoom="sel" ${sr ? "" : "disabled"}>${esc(t("clZoomSel"))}</button>
            <span class="cl-zoominfo">${C.view ? `${clock(axisReal(C.view.a))}–${clock(axisReal(C.view.b))} · ${hms(Math.max(1, axisReal(C.view.b) - axisReal(C.view.a)))}` : esc(t("clZoomFull"))}</span>
          </div>
          ${C.dispGaps.length ? `<label class="opt cl-compress" title="${esc(t("clHidePausesT"))}"><input type="checkbox" id="cl-compress" ${C.compress ? "checked" : ""}> ${esc(t("clHidePauses"))} <small>${C.dispGaps.length}× · ${esc(hms(pauseTot))}</small></label>` : ""}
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
          ${spec.smooth ? `<div class="sw-row"><button class="btn2" data-a="smooth" ${sr ? "" : "disabled"}>≈ ${esc(t("clSmooth"))}</button></div>` : ""}
          <div class="sw-row">
            <input id="cl-val" type="${ch === "spd" ? "text" : "number"}" ${ch === "spd" ? "" : `min="${ch === "d" ? 0 : spec.min}" max="${ch === "d" ? 300 : spec.max}"`} step="1" placeholder="${esc(ch === "spd" ? "km/h · 5:30" : spec.unit)}" value="${esc(C.setVal)}">
            <button class="btn2" data-a="set" ${sr ? "" : "disabled"}>${esc(t("clSetValue"))}</button>
          </div>
          ${sr ? nudgeRow("a") + nudgeRow("b") : ""}
          <div class="sw-row"><button class="btn2" data-a="clear" ${sr ? "" : "disabled"}>${esc(t("swClearSel"))}</button></div>
          ${ch === "hr" ? `<div class="sw-row"><label for="cl-max">${esc(t("clMaxHr"))}</label>
            <input id="cl-max" type="number" min="0" max="240" step="1" value="${C.hrMax}"> <span>bpm</span></div>
          <p class="note" style="margin:0">${esc(t("clMaxHrHint"))}</p>` : ""}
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
            <tr><td>${esc(chAvgLabel(ch))}</td><td>${valTxt(before.avg)}</td><td class="new">${valTxt(after.avg)}</td></tr>
            <tr><td>${esc(chMaxLabel(ch))}</td><td>${valTxt(before.max)}</td><td class="new">${valTxt(after.max)}</td></tr>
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
  document.querySelectorAll("#clean-work [data-ch]").forEach((b) => (b.onclick = () => {
    if (b.dataset.ch === C.channel) return;
    C.channel = b.dataset.ch;
    render();
  }));
  document.querySelectorAll("#clean-work [data-apply]").forEach((b) => (b.onclick = () => {
    const f = findings[Number(b.dataset.apply)];
    push({ ch: C.channel, a: f.a, b: f.b, mode: f.action });
  }));
  document.querySelectorAll("#clean-work [data-select]").forEach((b) => (b.onclick = () => {
    const f = findings[Number(b.dataset.select)];
    C.sel = { a: C.disp[f.a].t, b: C.disp[f.b].t };
    // liegt die Stelle ausserhalb des Ausschnitts, gleich hineinzoomen
    if (!C.view || (C.view.a <= C.sel.a && C.view.b >= C.sel.b)) { render(); return; }
    const pad = Math.max(10, (C.sel.b - C.sel.a) * 1.5);
    setView(C.sel.a - pad, C.sel.b + pad);
  }));
  document.querySelectorAll("#clean-work [data-zoom]").forEach((b) => (b.onclick = () => zoomAction(b.dataset.zoom)));
  const cp = $("#cl-compress");
  if (cp) cp.onchange = (e) => {
    const oldDisp = C.disp, oldView = C.view, oldSel = C.sel;
    C.compress = e.target.checked;
    try { localStorage.setItem(COMPRESS_KEY, C.compress ? "1" : "0"); } catch { /* Speicher gesperrt */ }
    buildAxis();
    const remap = (r) => { const q = r ? rangeOf(oldDisp, r.a, r.b) : null; return q ? { a: C.disp[q.a].t, b: C.disp[q.b].t } : null; };
    C.view = remap(oldView);
    C.sel = remap(oldSel);
    render();
  };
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
  const bytes = writeFit(buildClean(C.fit, C.recs, C.ops, { markNew: C.markNew }).list);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${C.name || "aktivitaet"}_werkstatt.fit` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
