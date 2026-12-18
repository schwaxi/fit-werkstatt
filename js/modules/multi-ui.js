// Oberflaeche fuer den Baustein "Multisport": Wechselpunkte verschieben.
import { mountLinkRow } from "../garmin-link.js";
import { expandZips } from "../zip.js";
import { t, getLang, onLang } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { smooth } from "../charts.js";
import { multiFromFit, setBound, suggestBound, buildMulti, ranges } from "./multi-edit.js";

const COL = { swimming: "#1f8fc9", cycling: "#e8741a", running: "#7b5cd6", transition: "#9aa3ad" };
const colOf = (s) => COL[s] ?? "#4c9a2a";
const M = { fit: null, name: "", orig: null, m: null, undo: [], markNew: true, map: null, layer: null, zoom: 240 };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const loc = () => (getLang() === "de" ? "de-AT" : "en-GB");
const clock = (s) => new Date(s * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const km = (m) => (m == null ? "–" : m >= 1000 ? (m / 1000).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " km" : Math.round(m) + " m");
const sportName = (s, i, m) => {
  if (s !== "transition") return t("sp_" + s) !== "sp_" + s ? t("sp_" + s) : s;
  const n = m.sessions.slice(0, i + 1).filter((x) => x.sport === "transition").length;
  return t("sp_transition") + " " + n;
};
const signed = (s) => (s > 0 ? "+" : s < 0 ? "−" : "±") + dur(Math.abs(s));

export function initMulti() {
  mountLinkRow(document.querySelector("#drop-multi").closest(".drops"), "drop-multi", "fit", "glLabelMine");
  const el = $("#drop-multi"), input = $("input", el);
  const take = (f) => f && load(f);
  input.addEventListener("change", () => take(input.files[0]));
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); take(e.dataTransfer.files[0]); });
  onLang(() => M.m && render(true));
  document.addEventListener("keydown", (e) => {
    if (!M.m || $("#tab-multi").hidden || e.target.closest("input,select,textarea")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  });
}

async function load(file) {
  const err = $("#multi-error");
  err.hidden = true;
  try {
    file = (await expandZips([file]))[0];
    const fit = readFit(new Uint8Array(await file.arrayBuffer()));
    M.fit = fit; M.name = file.name.replace(/\.fit$/i, "");
    M.orig = multiFromFit(fit); M.m = M.orig; M.undo = []; M.origRes = null;
    const st = $(".drop-state", $("#drop-multi")); st.removeAttribute("data-i18n");
    st.textContent = "✓ " + file.name; $("#drop-multi").classList.add("done");
    $("#multi-work").hidden = false;
    if (M.map) { M.map.remove(); M.map = null; }
    render(true);
  } catch (e) {
    const m = String(e?.message ?? e);
    err.textContent = m === "not-fit" ? t("errNotFit") : m === "zip" || m === "zip-no-fit" ? t("errZip") : m === "not-multi" ? t("errNotMulti") : t("errGeneric", { m });
    err.hidden = false;
    $("#multi-work").hidden = true;
  }
}

function apply(next) { if (next.bounds.join() === M.m.bounds.join()) return; M.undo.push(M.m); M.m = next; render(false); }
function undo() { if (M.undo.length) { M.m = M.undo.pop(); render(false); } }

// ---------------------------------------------------------------- Grafiken

/** Geschwindigkeit (km/h) im Zeitfenster mit farbigen Teilen; Linien fuer aktuellen und Original-Wechsel. */
function speedSvg(m, a, b, h, marks, W = 1000) {
  const x0 = 46, x1 = W - 8, y0 = 6, y1 = h - 20;
  const X = (tt) => x0 + ((tt - a) / (b - a)) * (x1 - x0);
  const pts = smooth(m.recs.filter((r) => r.t >= a - 10 && r.t <= b + 10).map((r) => [r.t, r.speed != null ? r.speed * 3.6 : null]), b - a > 1200 ? 20 : 3);
  const vals = pts.map((p) => p[1]).filter((v) => v != null).sort((p, q) => p - q);
  const hi = Math.max(5, (vals[Math.floor(vals.length * 0.995)] ?? 10) * 1.1);
  const Y = (v) => y1 - (Math.min(v, hi) / hi) * (y1 - y0);
  let svg = `<svg viewBox="0 0 ${W} ${h}" class="mu-svg">`;
  ranges(m).forEach(([ra, rb], i) => {
    const l = Math.max(ra, a), r = Math.min(rb, b);
    if (r <= l) return;
    svg += `<rect x="${X(l)}" y="${y0}" width="${X(r) - X(l)}" height="${y1 - y0}" fill="${colOf(m.sessions[i].sport)}" opacity=".13"/>`;
  });
  const step = b - a > 3600 ? 1800 : b - a > 1200 ? 600 : b - a > 300 ? 60 : 30;
  for (let tt = Math.ceil(a / step) * step; tt <= b; tt += step)
    svg += `<line x1="${X(tt)}" x2="${X(tt)}" y1="${y0}" y2="${y1}" stroke="#e5e1da"/><text x="${X(tt)}" y="${h - 5}" font-size="11" fill="#646b73" text-anchor="middle">${new Date(tt * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", ...(step < 60 ? { second: "2-digit" } : {}) })}</text>`;
  for (let k = 0; k <= 2; k++) { const v = (hi / 2) * k; svg += `<text x="${x0 - 5}" y="${Y(v) + 4}" font-size="10" fill="#646b73" text-anchor="end">${Math.round(v)}</text>`; }
  svg += `<text x="${x0 - 5}" y="${y0 + 8}" font-size="9" fill="#8a929b" text-anchor="end">km/h</text>`;
  // Linie je Teil eingefaerbt
  const rs = ranges(m);
  rs.forEach(([ra, rb], i) => {
    let d = "", prev = null;
    for (const [tt, v] of pts) {
      if (tt < Math.max(ra, a) || tt > Math.min(rb, b) || v == null) { prev = null; continue; }
      d += (prev == null || tt - prev > 15 ? "M" : "L") + X(tt).toFixed(1) + " " + Y(v).toFixed(1); prev = tt;
    }
    if (d) svg += `<path d="${d}" fill="none" stroke="${colOf(m.sessions[i].sport)}" stroke-width="1.8" stroke-linejoin="round"/>`;
  });
  for (const mk of marks) {
    if (mk.t < a || mk.t > b) continue;
    svg += `<line x1="${X(mk.t)}" x2="${X(mk.t)}" y1="${y0 - 2}" y2="${y1}" stroke="${mk.color ?? "#23292f"}" stroke-width="${mk.w ?? 2}" ${mk.dash ? 'stroke-dasharray="4 4"' : ""}/>`;
  }
  return svg + `<rect class="mu-hit" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="transparent" data-a="${a}" data-b="${b}"/></svg>`;
}

function strip(m) {
  const total = m.end - m.t0;
  return `<div class="mu-strip">${ranges(m).map(([a, b], i) => {
    const s = m.sessions[i];
    return `<div style="flex:${b - a};background:${colOf(s.sport)}" title="${esc(sportName(s.sport, i, m))} ${dur(b - a)}"><span>${(b - a) / total > 0.07 ? esc(sportName(s.sport, i, m)) : ""}</span></div>`;
  }).join("")}</div>`;
}

// ---------------------------------------------------------------- Darstellung

function render(full) {
  const m = M.m, o = M.orig;
  const res = buildMulti(M.fit, m, { markNew: M.markNew });
  const origRes = M.origRes ??= buildMulti(M.fit, o, { markNew: false });
  const cards = m.bounds.map((b, k) => {
    const from = sportName(m.sessions[k].sport, k, m), to = sportName(m.sessions[k + 1].sport, k + 1, m);
    const diff = b - o.bounds[k];
    const a0 = b - M.zoom / 2, b0 = b + M.zoom / 2;
    return `<div class="card mu-card" data-k="${k}">
      <div class="mu-head"><strong>${esc(t("muChange"))} ${k + 1}: <span style="color:${colOf(m.sessions[k].sport)}">${esc(from)}</span> → <span style="color:${colOf(m.sessions[k + 1].sport)}">${esc(to)}</span></strong>
        <span class="mu-time">${clock(b)}</span>${diff ? `<span class="badge warn">${esc(signed(diff))} ${esc(t("muVsOrig"))}</span>` : ""}</div>
      ${speedSvg(m, a0, b0, 150, [{ t: o.bounds[k], dash: true, color: "#8a929b", w: 1.5 }, { t: b }], 560)}
      <div class="mu-ctl">
        <button class="btn2" data-d="-10">−10 s</button><button class="btn2" data-d="-1">−1 s</button>
        <button class="btn2" data-d="1">+1 s</button><button class="btn2" data-d="10">+10 s</button>
        <button class="btn2" data-act="sug" title="${esc(t("muSugT"))}">✨ ${esc(t("muSug"))}</button>
        <button class="btn2" data-act="orig" ${diff ? "" : "disabled"}>${esc(t("muOrig"))}</button>
      </div>
    </div>`;
  }).join("");

  const rows = res.summary.map((s, i) => `<tr><td><i class="mu-dot" style="background:${colOf(s.sport)}"></i>${esc(sportName(s.sport, i, m))}</td>
    <td>${clock(s.a)}</td><td>${dur(origRes.summary[i].dur)}</td><td class="${s.changed ? "new" : ""}">${dur(s.dur)}</td>
    <td>${km(origRes.summary[i].dist)}</td><td class="${s.changed ? "new" : ""}">${km(s.dist)}</td></tr>`).join("");

  const work = $("#multi-work");
  if (full || !work.querySelector(".mu-grid")) {
    work.innerHTML = `
      <div class="card"><h2>${esc(t("muOverview"))}</h2><div id="mu-strip"></div><div id="mu-over"></div>
        <p class="hint">${esc(t("muHint"))}</p>
        <div class="mu-zoom">${esc(t("muZoom"))}: ${[120, 240, 600].map((z) => `<button class="mini ${z === M.zoom ? "on" : ""}" data-zoom="${z}">±${z / 2 >= 60 ? z / 120 + " min" : z / 2 + " s"}</button>`).join("")}</div></div>
      <div class="mu-grid"><div id="mu-cards"></div>
        <div class="sw-side">
          <div class="card"><div id="mu-map" class="mu-map"></div></div>
        </div></div>
      <div class="card mu-rescard" id="mu-res"></div>`;
    work.querySelectorAll("[data-zoom]").forEach((b) => (b.onclick = () => { M.zoom = Number(b.dataset.zoom); render(true); }));
  }
  $("#mu-strip").innerHTML = strip(m);
  $("#mu-over").innerHTML = speedSvg(m, m.t0, m.end, 130, m.bounds.map((b) => ({ t: b, w: 1.5 })));
  $("#mu-cards").innerHTML = cards;
  $("#mu-res").innerHTML = `<h3>${esc(t("result"))}</h3>
    <table class="res mu-res"><tr><th></th><th>${esc(t("muStart"))}</th><th colspan="2">${esc(t("swTime"))}</th><th colspan="2">${esc(t("distance"))}</th></tr>
    <tr class="sub"><th></th><th></th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th></tr>${rows}</table>
    <div class="sw-row" style="margin-top:10px"><button class="btn2" id="mu-undo" ${M.undo.length ? "" : "disabled"}>↶ ${esc(t("swUndo"))}</button>
      <button class="btn2" id="mu-reset" ${m !== o ? "" : "disabled"}>${esc(t("swReset"))}</button></div>
    <label class="opt"><input type="checkbox" id="mu-new" ${M.markNew ? "checked" : ""}> ${esc(t("optNew"))}</label>
    <p><button class="btn" id="mu-dl">⬇ ${esc(t("download"))}</button></p>
    <ol class="howto"><li>${esc(t("howto1"))}</li><li>${esc(t("howto2"))}</li><li>${esc(t("howto3"))}</li></ol>
    <p class="note">${esc(t("muNote"))}</p>`;

  // Ereignisse
  document.querySelectorAll(".mu-card").forEach((c) => {
    const k = Number(c.dataset.k);
    c.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => apply(setBound(M.m, k, M.m.bounds[k] + Number(b.dataset.d)))));
    c.querySelector("[data-act=sug]").onclick = () => apply(setBound(M.m, k, suggestBound(M.m, k)));
    c.querySelector("[data-act=orig]").onclick = () => apply(setBound(M.m, k, M.orig.bounds[k]));
    const hit = c.querySelector(".mu-hit");
    hit.onclick = (e) => {
      const r = hit.getBoundingClientRect(), f = (e.clientX - r.left) / r.width;
      apply(setBound(M.m, k, Number(hit.dataset.a) + f * (Number(hit.dataset.b) - Number(hit.dataset.a))));
    };
  });
  const over = $("#mu-over .mu-hit");
  over.onclick = (e) => {
    // Klick in die Uebersicht: naechsten Wechsel dorthin legen
    const r = over.getBoundingClientRect(), tt = M.m.t0 + ((e.clientX - r.left) / r.width) * (M.m.end - M.m.t0);
    let k = 0; M.m.bounds.forEach((b, j) => { if (Math.abs(b - tt) < Math.abs(M.m.bounds[k] - tt)) k = j; });
    apply(setBound(M.m, k, tt));
  };
  $("#mu-undo").onclick = undo;
  $("#mu-reset").onclick = () => { if (M.m !== M.orig) { M.undo.push(M.m); M.m = M.orig; render(false); } };
  $("#mu-new").onchange = (e) => (M.markNew = e.target.checked);
  $("#mu-dl").onclick = () => {
    const bytes = writeFit(buildMulti(M.fit, M.m, { markNew: M.markNew }).list);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${M.name || "multisport"}_werkstatt.fit` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  drawMap();
}

function drawMap() {
  const m = M.m, el = $("#mu-map");
  const pos = m.recs.filter((r) => r.lat != null);
  if (!window.L || pos.length < 2) { el.hidden = true; return; }
  if (!M.map || M.map.getContainer() !== el) {
    M.map = L.map(el, { scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(M.map);
    M.map.fitBounds(L.latLngBounds(pos.map((r) => [r.lat, r.lon])), { padding: [10, 10] });
  }
  if (M.layer) M.layer.remove();
  M.layer = L.layerGroup().addTo(M.map);
  ranges(m).forEach(([a, b], i) => {
    const seg = [], lines = [];
    for (const r of pos) { if (r.t < a || r.t > b) continue; if (seg.length && r.t - seg.at(-1).t > 30) { lines.push(seg.splice(0)); } seg.push(r); }
    if (seg.length) lines.push(seg);
    for (const l of lines) L.polyline(l.map((r) => [r.lat, r.lon]), { color: colOf(m.sessions[i].sport), weight: 4, opacity: 0.85 }).addTo(M.layer);
  });
  m.bounds.forEach((b, k) => {
    const r = pos.reduce((p, q) => (Math.abs(q.t - b) < Math.abs(p.t - b) ? q : p));
    L.circleMarker([r.lat, r.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#23292f", fillOpacity: 1 }).bindTooltip(`${t("muChange")} ${k + 1}`).addTo(M.layer);
  });
}
