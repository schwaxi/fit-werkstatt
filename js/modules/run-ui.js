// Oberflaeche fuer den Baustein "Lauf ergaenzen".
import { t, getLang, onLang, applyStatic } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { trackFromFile } from "../track.js";
import { analyze, buildMerge, monitorHrFromFit, setStand, setGradeMode, setRouteCandidate, setSegMode } from "./run-merge.js";
import { lineChart, smooth, timeAxis } from "../charts.js";
import { hasExtension, activityId, fetchDetails } from "../garmin-link.js";

const S = { mineFit: null, mineName: "", colTrack: null, monitor: [], monFiles: 0, an: null, res: null,
  opts: { distFactor: true, useStrap: true, lapMode: null, markNew: true } };
let map = null, fillLayer = null, posMarker = null, timer = null;
const $ = (sel, root = document) => root.querySelector(sel);

// ---------------------------------------------------------------- Formatierung
const loc = () => (getLang() === "de" ? "de-AT" : "en-GB");
const fmtClock = (s) => new Date(s * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtDur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const fmtKm = (m) => (m / 1000).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " km";
const fmtPace = (sPerKm) => (Number.isFinite(sPerKm) && sPerKm > 0 ? fmtDur(sPerKm) + " /km" : t("none"));
const num = (v, d = 2) => v.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------------------------------------------------------------- Dateien
function setupDrop(id, multiple, onFiles) {
  const el = $("#" + id), input = $("input", el);
  input.addEventListener("change", () => input.files.length && onFiles([...input.files]));
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault(); el.classList.remove("over");
    const files = [...e.dataTransfer.files];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  });
}
function markDrop(id, text) {
  const el = $("#" + id);
  el.classList.add("done");
  const st = $(".drop-state", el);
  st.removeAttribute("data-i18n");
  st.textContent = "✓ " + text;
}
function showError(msg) { const e = $("#run-error"); e.textContent = msg; e.hidden = !msg; }
function errText(err) {
  const m = String(err?.message ?? err);
  if (m === "not-fit") return t("errNotFit");
  if (m === "gpx-no-time" || m === "gpx-empty") return t("errGpx");
  if (m === "route-no-match") return t("errRouteNoMatch");
  if (m === "json-unknown") return t("errJson");
  return t("errGeneric", { m });
}

// Link aus Garmin Connect -> Aktivitaetsdetails ueber die Browser-Erweiterung holen
function setupGarminLink() {
  const inp = $("#gl-url"), btn = $("#gl-go"), msg = $("#gl-msg");
  const say = (k, v, cls = "") => { msg.dataset.k = k; msg.dataset.v = v ?? ""; msg.className = "gl-msg " + cls; msg.innerHTML = t(k, { id: esc(v ?? "") }); };
  hasExtension().then((ok) => { if (!ok) say("glNoExt", "", "hint"); else say("glReady", ""); });
  onLang(() => msg.dataset.k && (msg.innerHTML = t(msg.dataset.k, { id: esc(msg.dataset.v) })));
  const go = async () => {
    const id = activityId(inp.value);
    if (!id) return say("glBadLink", "", "err");
    if (!(await hasExtension())) return say("glNoExt", "", "hint");
    btn.disabled = true; say("glLoading", id);
    const r = await fetchDetails(id);
    btn.disabled = false;
    if (!r.ok) return say(r.error === "login" ? "glLogin" : r.error === "not-found" ? "glNotFound" : "glFail", r.error === "login" || r.error === "not-found" ? id : r.error, "err");
    try {
      const name = `garmin_${id}.json`;
      S.colTrack = trackFromFile(name, new TextEncoder().encode(JSON.stringify(r.json)));
      markDrop("drop-col", `${name} · ${t("points", { n: S.colTrack.pts.length })}`);
      say("glDone", id, "ok"); showError(""); run();
    } catch (e) { showError(errText(e)); say("", ""); }
  };
  btn.addEventListener("click", go);
  inp.addEventListener("keydown", (e) => e.key === "Enter" && go());
}

export function initRun() {
  setupDrop("drop-mine", false, async ([f]) => {
    try {
      S.mineFit = readFit(new Uint8Array(await f.arrayBuffer()));
      S.mineName = f.name.replace(/\.fit$/i, "");
      markDrop("drop-mine", `${f.name} · ${t("points", { n: S.mineFit.by.recordMesgs?.length ?? 0 })}`);
      showError(""); run();
    } catch (e) { showError(errText(e)); }
  });
  setupGarminLink();
  setupDrop("drop-col", false, async ([f]) => {
    try {
      S.colTrack = trackFromFile(f.name, new Uint8Array(await f.arrayBuffer()));
      markDrop("drop-col", `${f.name} · ${t("points", { n: S.colTrack.pts.length })}`);
      showError(""); run();
    } catch (e) { showError(errText(e)); }
  });
  setupDrop("drop-mon", true, async (files) => {
    try {
      for (const f of files) { S.monitor.push(...monitorHrFromFit(readFit(new Uint8Array(await f.arrayBuffer())))); S.monFiles++; }
      S.monitor.sort((a, b) => a.t - b.t);
      markDrop("drop-mon", t("monLoaded", { n: S.monitor.length, f: S.monFiles }));
      showError(""); if (S.an) recompute();
    } catch (e) { showError(errText(e)); }
  });
  onLang(() => { if (S.an) renderWork(); });
}

function run() {
  if (!S.mineFit || !S.colTrack) return;
  try {
    S.an = analyze(S.mineFit, S.colTrack);
    const m = S.an.mine, c = S.an.col;
    if (c.at(-1).t < m[0].t || c[0].t > m.at(-1).t) throw new Error(t("errNoOverlap"));
    S.opts.lapMode = null;
    renderWork();
  } catch (e) { showError(errText(e)); $("#run-work").hidden = true; }
}

// ---------------------------------------------------------------- Aufbau
function renderWork() {
  const an = S.an, w = $("#run-work");
  w.hidden = false;
  const hm = an.hrModel;
  const hrTxt = !hm ? t("none") : hm.offsetOnly ? t("hrOffsetTxt", { b: (hm.b >= 0 ? "+ " : "− ") + Math.abs(Math.round(hm.b)) })
    : t("hrModelTxt", { a: num(hm.a, 2), b: num(hm.b, 0) }) + (hm.r2 != null ? ` (R² ${num(hm.r2, 2)})` : "");
  const origLaps = S.mineFit.by.lapMesgs ?? [];
  const dl = origLaps.filter((l) => l.lapTrigger === "distance");
  const autoD = dl.length >= 2 ? Math.round([...dl.map((l) => l.totalDistance)].sort((a, b) => a - b)[dl.length >> 1] / 10) * 10 : 0;
  if (S.opts.lapMode == null) S.opts.lapMode = autoD ? "auto" : "keep";

  w.innerHTML = `
  <div class="grid2">
    <div class="card"><h2 data-i18n="compare"></h2>
      ${an.mode === "route" ? `<dl class="kv">
        <dt data-i18n="routeMode"></dt><dd>${esc(t("routeModeTxt"))}</dd>
        <dt data-i18n="cadFallback"></dt><dd>${an.cadFallback ? Math.round(an.cadFallback * 2) + " spm" : t("none")}</dd>
        <dt data-i18n="altOffset"></dt><dd>${num(an.segments[0].altOffset, 1)} m</dd>
      </dl><p class="note">${esc(t("routeHint"))}</p>` : `<dl class="kv">
        <dt data-i18n="offset"></dt><dd>${an.offset} s</dd>
        <dt data-i18n="factor"></dt><dd>${num(an.factor, 3)}</dd>
        <dt data-i18n="hrModel"></dt><dd>${esc(hrTxt)}</dd>
        <dt data-i18n="cadRatio"></dt><dd>${num(an.cadRatio, 3)}</dd>
        <dt data-i18n="altOffset"></dt><dd>${num(an.altOffset, 1)} m</dd>
        <dt data-i18n="overlap"></dt><dd>${fmtDur(an.overlapSeconds)}</dd>
      </dl>`}
      ${an.beats.length ? `<p class="hint">❤ ${esc(t("strapFound"))}</p>` : ""}
    </div>
    <div class="card"><h2 data-i18n="options"></h2>
      <div class="opts">
        ${an.mode === "route" ? `<label><input type="checkbox" id="o-grade" ${an.grade.on ? "checked" : ""}> <span data-i18n="optGrade"></span></label>
        <small style="margin:-4px 0 4px 26px">${esc(t("gradeInfo", { a: num(an.grade.alpha / 0.6, 2) }))} (${esc(t(an.grade.source === "mine" ? "gradeMine" : "gradeDefault"))}). ${esc(t("gradeHelp"))}</small>` : ""}
        <label ${an.mode === "route" ? "hidden" : ""}><input type="checkbox" id="o-factor" ${S.opts.distFactor ? "checked" : ""}> <span data-i18n="optFactor"></span></label>
        <label ${an.beats.length ? "" : "hidden"}><input type="checkbox" id="o-strap" ${S.opts.useStrap ? "checked" : ""}> <span data-i18n="optStrap"></span></label>
        <label><input type="checkbox" id="o-new" ${S.opts.markNew ? "checked" : ""}> <span data-i18n="optNew"></span></label>
        <label><span data-i18n="optLaps"></span>:
          <select id="o-laps">
            ${autoD ? `<option value="auto">${esc(t("lapsAuto", { d: num(autoD / 1000, autoD % 1000 ? 2 : 0) }))}</option>` : ""}
            <option value="keep">${esc(t("lapsKeep"))}</option>
          </select></label>
      </div>
    </div>
  </div>
  <div class="card"><h2 data-i18n="timeline"></h2>
    <div class="legend"><span><i style="background:var(--mine)"></i>${esc(t("me"))}</span><span><i style="background:var(--col)"></i>${esc(t("companion"))}</span><span><i style="background:var(--fill)"></i>${esc(t("filled"))}</span></div>
    <div class="timeline" id="timeline"></div>
    <h2 style="margin-top:16px" data-i18n="segments"></h2>
    <div class="seglist" id="seglist"></div>
  </div>
  <div class="card"><h2 data-i18n="map"></h2><div id="map"></div></div>
  <div class="card charts-card" id="charts"><h2 data-i18n="charts"></h2>
    <div class="xh-tip" id="xh-tip" hidden></div>
    <div class="chart"><h3 data-i18n="hr"></h3><div id="c-hr"></div></div>
    <div class="chart"><h3 data-i18n="pace"></h3><div id="c-pace"></div></div>
    <div class="chart"><h3 data-i18n="elev"></h3><div id="c-elev"></div></div>
  </div>
  <div class="card" id="result"></div>`;
  applyStatic(w);
  $("#o-laps").value = S.opts.lapMode;
  if ($("#o-grade")) $("#o-grade").onchange = (e) => { setGradeMode(S.an, e.target.checked); recompute(); };
  $("#o-factor").onchange = (e) => { S.opts.distFactor = e.target.checked; recompute(); };
  $("#o-strap").onchange = (e) => { S.opts.useStrap = e.target.checked; recompute(); };
  $("#o-new").onchange = (e) => { S.opts.markNew = e.target.checked; recompute(); };
  $("#o-laps").onchange = (e) => { S.opts.lapMode = e.target.value; recompute(); };
  renderSegments();
  renderMap();
  recompute();
}

function renderSegments() {
  const box = $("#seglist"), segs = S.an.segments;
  if (!segs.length) { box.innerHTML = `<p class="note">${esc(t("noSegments"))}</p>`; return; }
  box.innerHTML = segs.map((s) => `
    <div class="seg-row ${s.selected ? "on" : ""}" data-id="${s.id}">
      <div class="seg-head">
        <label><input type="checkbox" ${s.selected ? "checked" : ""}> ${esc(t("kind_" + s.kind))}</label>
        <span class="meta" data-meta></span>
        ${s.strap > 0.5 ? `<span class="badge">❤ ${esc(t("strap", { p: Math.round(s.strap * 100) }))}</span>` : ""}
        ${s.edge > 50 ? `<span class="badge warn">${esc(t("edgeWarn", { m: s.edge }))}</span>` : ""}
      </div>
      ${s.mode === "route" ? `<div class="ranges">
        <span>${esc(t("stand"))}</span><input type="range" data-k="stand" min="0" max="${s.standMax}" step="5" value="${s.stand}"><output data-o="stand"></output>
        <span></span><small>${esc(t("standHint"))}</small><span></span>
        ${s.cands?.length > 1 ? `<span>${esc(t("variant"))}</span><select data-k="cand">${s.cands.map((c, k) => `<option value="${k}" ${k === s.cand ? "selected" : ""}>${esc(t("variantOpt", {
          n: k + 1, d: fmtKm(c.dist), p: fmtPace(1000 / c.v),
          a: num(S.an.routePts[c.i1].dist / 1000, 1), b: num(S.an.routePts[c.i2].dist / 1000, 1) }))}</option>`).join("")}</select><span></span>
        <span></span><small>${esc(t("variantHint"))}</small><span></span>` : ""}
      </div>` : `<div class="ranges">
        ${s.spatial ? `<span>${esc(t("mapping"))}</span><select data-k="mode">
          <option value="time" ${s.mode === "time" ? "selected" : ""}>${esc(t("mapTime"))}</option>
          <option value="spatial" ${s.mode === "spatial" ? "selected" : ""}>${esc(t("mapSpatial"))}</option></select><span></span>
          <span></span><small data-spatial-info></small><span></span>` : ""}
        <span data-tr>${esc(t("from"))}</span><input type="range" data-k="a" min="${s.min}" max="${s.max}" step="1" value="${s.a}"><output data-o="a"></output>
        <span data-tr>${esc(t("to"))}</span><input type="range" data-k="b" min="${s.min}" max="${s.max}" step="1" value="${s.b}"><output data-o="b"></output>
      </div>`}
    </div>`).join("");
  box.querySelectorAll(".seg-row").forEach((row) => {
    const s = segs[row.dataset.id];
    const upd = () => {
      row.classList.toggle("on", s.selected);
      if (s.spatial) {
        const sp = s.mode === "spatial";
        row.querySelectorAll("[data-tr], input[data-k=a], input[data-k=b], output[data-o=a], output[data-o=b]").forEach((el) => (el.hidden = sp));
        const pr = s.paceRatio ? Math.round((s.paceRatio - 1) * 100) : null;
        $("[data-spatial-info]", row).textContent = !sp ? "" : (pr == null ? "" : pr > 0 ? t("faster", { p: pr }) : pr < 0 ? t("slower", { p: -pr }) : t("same")) + " " + t("spatialHint");
      }
      if (s.mode === "route") $("[data-o=stand]", row).textContent = fmtDur(s.stand) + " " + t("min");
      else { $("[data-o=a]", row).textContent = fmtClock(s.a); $("[data-o=b]", row).textContent = fmtClock(s.b); }
      const d = S.an.colAt ? segDist(s) : 0;
      $("[data-meta]", row).textContent = `${fmtClock(s.a)} – ${fmtClock(s.b)} · ${fmtDur(s.b - s.a)} ${t("min")} · ${fmtKm(d)}`;
    };
    const ms = $("select[data-k=mode]", row);
    if (ms) ms.onchange = () => { setSegMode(S.an, s, ms.value); row.querySelector("input[data-k=a]").value = s.a; row.querySelector("input[data-k=b]").value = s.b; upd(); recompute(); };
    const cs = $("select[data-k=cand]", row);
    if (cs) cs.onchange = () => { setRouteCandidate(S.an, s, Number(cs.value)); upd(); recompute(); };
    $("input[type=checkbox]", row).onchange = (e) => { s.selected = e.target.checked; upd(); recompute(); };
    row.querySelectorAll("input[type=range]").forEach((r) => r.addEventListener("input", () => {
      const v = Number(r.value);
      if (r.dataset.k === "stand") { setStand(S.an, s, v); upd(); recomputeSoon(); return; }
      if (r.dataset.k === "a") s.a = Math.min(v, s.b - 1); else s.b = Math.max(v, s.a + 1);
      r.value = s[r.dataset.k];
      upd(); recomputeSoon();
    }));
    upd();
  });
}
function segDist(s) {
  if (s.mode === "route" || s.mode === "spatial") return s.dist;
  const c = S.an.col, at = S.an.colAt;
  const cl = (x) => Math.min(c.at(-1).t, Math.max(c[0].t, x));
  const f = S.opts.distFactor ? S.an.factor : 1;
  const da = at(cl(s.a), "dist"), db = at(cl(s.b), "dist");
  return da != null && db != null ? Math.max(0, (db - da) * f) : 0;
}

// ---------------------------------------------------------------- Berechnen
function recomputeSoon() { clearTimeout(timer); timer = setTimeout(recompute, 120); }
function recompute() {
  try {
    S.res = buildMerge(S.mineFit, S.an, { ...S.opts, segments: S.an.segments, monitor: S.monitor });
    renderTimeline(); updateMap(); renderCharts(); renderResult();
  } catch (e) { console.error(e); showError(errText(e)); }
}

function range() {
  const m = S.an.mine, c = S.an.col;
  return [Math.min(m[0].t, c[0].t), Math.max(m.at(-1).t, c.at(-1).t)];
}
function blocks(pts, maxGap) {
  const out = []; let s = pts[0].t, last = pts[0].t;
  for (const p of pts) { if (p.t - last > maxGap) { out.push([s, last]); s = p.t; } last = p.t; }
  out.push([s, last]); return out;
}

function renderTimeline() {
  const [t0, t1] = range();
  const x0 = 60, x1 = 990, X = (v) => x0 + (v - t0) / (t1 - t0) * (x1 - x0);
  const row = (y, label, bars, color, h = 16) => `<text x="0" y="${y + 12}" font-size="12" fill="#646b73">${esc(label)}</text>` +
    bars.map(([a, b]) => `<rect x="${X(a)}" y="${y}" width="${Math.max(1.5, X(b) - X(a))}" height="${h}" rx="3" fill="${color}"/>`).join("");
  const mineBlocks = [];
  { let s = S.an.mine[0].t; for (const q of S.an.pauses) { mineBlocks.push([s, q.p1]); s = q.p2; } mineBlocks.push([s, S.an.mine.at(-1).t]); }
  const segs = S.an.segments.map((s) => s.selected
    ? `<rect class="seg" data-id="${s.id}" x="${X(s.a)}" y="56" width="${Math.max(2, X(s.b) - X(s.a))}" height="16" rx="3" fill="#e8741a"/>`
    : `<rect class="seg" data-id="${s.id}" x="${X(s.min)}" y="56" width="${Math.max(2, X(s.max) - X(s.min))}" height="16" rx="3" fill="none" stroke="#e8741a" stroke-dasharray="4 3"/>`).join("");
  $("#timeline").innerHTML = `<svg viewBox="0 0 1000 96">
    ${timeAxis(t0, t1, 78, x0, x1)}
    ${row(4, t("me"), mineBlocks, "#1f6fd1")}
    ${row(30, t("companion"), blocks(S.an.col, 30), "#8a929b")}
    <text x="0" y="68" font-size="12" fill="#646b73">${esc(t("filled"))}</text>${segs}
  </svg>`;
  $("#timeline").querySelectorAll(".seg").forEach((r) => r.addEventListener("click", () => {
    const s = S.an.segments[r.dataset.id]; s.selected = !s.selected;
    const cb = $(`.seg-row[data-id="${s.id}"] input[type=checkbox]`); if (cb) { cb.checked = s.selected; cb.dispatchEvent(new Event("change")); }
  }));
}

// ---------------------------------------------------------------- Karte
function lines(pts, maxGap) {
  const out = []; let cur = [];
  pts.forEach((p, i) => {
    if (p.lat == null) return;
    if (cur.length && p.t - pts[i - 1].t > maxGap) { out.push(cur); cur = []; }
    cur.push([p.lat, p.lon]);
  });
  if (cur.length) out.push(cur);
  return out;
}
function renderMap() {
  if (!window.L) { $("#map").textContent = "Map unavailable"; return; }
  if (map) { map.remove(); map = null; }
  map = L.map("map", { scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const col = L.polyline(lines(S.an.routePts ?? S.an.col, 30), { color: "#8a929b", weight: 3, dashArray: "6 6" }).addTo(map);
  L.polyline(lines(S.an.mine, 10), { color: "#1f6fd1", weight: 4 }).addTo(map);
  fillLayer = L.layerGroup().addTo(map);
  posMarker = L.circleMarker([0, 0], { radius: 7, color: "#fff", weight: 2, fillColor: "#23292f", fillOpacity: 1 });
  const b = col.getBounds();
  if (b.isValid()) map.fitBounds(b, { padding: [20, 20] });
}
function updateMap() {
  if (!map || !fillLayer) return;
  fillLayer.clearLayers();
  const pts = S.res.recs.map((r, i) => ({ t: S.res.meta[i].t, src: S.res.meta[i].src, lat: r.positionLat != null ? r.positionLat * 180 / 2 ** 31 : null, lon: r.positionLong != null ? r.positionLong * 180 / 2 ** 31 : null }));
  const fills = pts.filter((p) => p.src === "fill");
  if (fills.length) L.polyline(lines(fills, 30), { color: "#e8741a", weight: 5 }).addTo(fillLayer);
}

// ---------------------------------------------------------------- Diagramme
function renderCharts() {
  const [t0, t1] = range();
  S.chartRange = [t0, t1];
  setupCrosshair();
  const bands = S.an.segments.filter((s) => s.selected).map((s) => [s.a, s.b]);
  const fillPts = S.res.meta.map((m, i) => [m, S.res.recs[i]]).filter(([m]) => m.src === "fill");
  $("#c-hr").innerHTML = lineChart({
    t0, t1, bands,
    series: [
      { pts: S.an.col.map((p) => [p.t, p.hr]), color: "#8a929b", width: 1, opacity: 0.8 },
      { pts: S.an.mine.map((p) => [p.t, p.hr]), color: "#1f6fd1", gap: 10 },
      { pts: fillPts.map(([m, r]) => [m.t, r.heartRate]), color: "#e8741a", width: 2, gap: 30 },
    ],
  });
  const pace = (pts) => smooth(pts.map(([tt, v]) => [tt, v > 1.2 ? 1000 / v : null]), 10);
  const elevPts = [...S.an.mine.map((p) => [p.t, p.alt]), ...fillPts.map(([m, r]) => [m.t, r.enhancedAltitude ?? r.altitude])].sort((x, y) => x[0] - y[0]);
  $("#c-pace").innerHTML = lineChart({
    t0, t1, bands, invert: true, fmt: (v) => fmtDur(v), bg: { pts: elevPts, label: t("elev") },
    series: [
      { pts: pace(S.an.col.map((p) => [p.t, p.speed * (S.opts.distFactor ? S.an.factor : 1)])), color: "#8a929b", width: 1, opacity: 0.8 },
      { pts: pace(S.an.mine.map((p) => [p.t, p.speed])), color: "#1f6fd1", gap: 10 },
      { pts: pace(fillPts.map(([m, r]) => [m.t, r.enhancedSpeed ?? r.speed])), color: "#e8741a", width: 2, gap: 30 },
    ],
  });
  $("#c-elev").innerHTML = lineChart({
    t0, t1, bands, height: 130, fmt: (v) => Math.round(v) + " m",
    series: [
      { pts: S.an.mine.map((p) => [p.t, p.alt]), color: "#1f6fd1", gap: 10 },
      { pts: fillPts.map(([m, r]) => [m.t, r.enhancedAltitude ?? r.altitude]), color: "#e8741a", width: 2, gap: 30 },
    ],
  });
}

// ---------------------------------------------------------------- Ergebnis
function renderResult() {
  const r = S.res, s = r.summary, os = S.mineFit.by.sessionMesgs?.[0] ?? {};
  const origHr = (() => { const h = S.an.mine.map((p) => p.hr).filter((v) => v > 0); return h.length ? Math.round(h.reduce((a, b) => a + b) / h.length) : null; })();
  const srcs = Object.entries(r.hrStats).map(([k, n]) => `<span>${esc(t("src_" + k))}: ${fmtDur(n)}</span>`).join("");
  $("#result").innerHTML = `
    <h2>${esc(t("result"))}</h2>
    <table class="res">
      <tr><th></th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th></tr>
      <tr><td>${esc(t("distance"))}</td><td>${fmtKm(os.totalDistance ?? 0)}</td><td class="new">${fmtKm(s.distance)}</td></tr>
      <tr><td>${esc(t("timer"))}</td><td>${fmtDur(os.totalTimerTime ?? 0)}</td><td class="new">${fmtDur(s.timer)}</td></tr>
      <tr><td>${esc(t("avgPace"))}</td><td>${fmtPace((os.totalTimerTime ?? 0) / ((os.totalDistance ?? 0) / 1000))}</td><td class="new">${fmtPace(s.timer / (s.distance / 1000))}</td></tr>
      <tr><td>${esc(t("avgHr"))}</td><td>${origHr ?? t("none")}</td><td class="new">${s.avgHr ?? t("none")}</td></tr>
    </table>
    ${srcs ? `<div class="srcs"><strong>${esc(t("hrSources"))}:</strong>${srcs}</div>` : ""}
    <p><button class="btn" id="dl" ${s.filledPoints ? "" : "disabled"}>⬇ ${esc(t("download"))}</button></p>
    <h3 style="font-size:.95rem;margin-top:18px">${esc(t("howto"))}</h3>
    <ol class="howto"><li>${esc(t("howto1"))}</li><li>${esc(t("howto2"))}</li><li>${esc(t("howto3"))}</li></ol>
    <p class="note">${esc(t("note"))}</p>`;
  $("#dl").onclick = () => {
    const bytes = writeFit(S.res.list);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${S.mineName || "aktivitaet"}_werkstatt.fit` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
}

// ---------------------------------------------------------------- Fadenkreuz
// Senkrechte Linie ueber alle Diagramme, Werte-Fenster und Position auf der Karte.
const X0 = 60, X1 = 990; // wie in charts.js (viewBox-Breite 1000)
let xhReady = false;
function setupCrosshair() {
  if (xhReady && document.getElementById("charts")?.dataset.xh) return;
  const card = document.getElementById("charts");
  if (!card) return;
  card.dataset.xh = "1"; xhReady = true;
  const tip = document.getElementById("xh-tip");
  const hide = () => {
    tip.hidden = true;
    card.querySelectorAll(".xh-line").forEach((l) => l.remove());
    if (posMarker && map?.hasLayer(posMarker)) posMarker.remove();
  };
  const move = (e) => {
    const svg = e.target.closest?.(".chart svg");
    if (!svg || !S.res || !S.chartRange) return hide();
    const r = svg.getBoundingClientRect();
    const xv = (e.clientX - r.left) / r.width * 1000;
    if (xv < X0 || xv > X1) return hide();
    const [t0, t1] = S.chartRange;
    const t = t0 + (xv - X0) / (X1 - X0) * (t1 - t0);
    card.querySelectorAll(".chart svg").forEach((sv) => {
      let l = sv.querySelector(".xh-line");
      const h = sv.viewBox.baseVal.height;
      if (!l) { l = document.createElementNS("http://www.w3.org/2000/svg", "line"); l.setAttribute("class", "xh-line"); sv.appendChild(l); }
      l.setAttribute("x1", xv); l.setAttribute("x2", xv); l.setAttribute("y1", 4); l.setAttribute("y2", h - 22);
    });
    const v = valuesAt(t);
    tip.innerHTML = `<strong>${fmtClock(t)}</strong>` + (v ? `
      ${v.fill ? `<span class="xh-fill">${esc(t_("filled"))}</span>` : ""}
      <div><span>${esc(t_("hr"))}</span><b>${v.hr != null ? v.hr + " bpm" : t_("none")}</b></div>
      <div><span>${esc(t_("pace"))}</span><b>${v.pace ? fmtPace(v.pace) : t_("none")}</b></div>
      <div><span>${esc(t_("elev"))}</span><b>${v.alt != null ? Math.round(v.alt) + " m" : t_("none")}</b></div>
      <div><span>${esc(t_("distance"))}</span><b>${v.dist != null ? fmtKm(v.dist) : t_("none")}</b></div>` : `<div class="note">${esc(t_("pauseHere"))}</div>`);
    tip.hidden = false;
    const cr = card.getBoundingClientRect();
    const x = e.clientX - cr.left, y = e.clientY - cr.top;
    const w = tip.offsetWidth;
    tip.style.left = (x + 16 + w > cr.width ? x - 16 - w : x + 16) + "px";
    tip.style.top = Math.max(8, y - 40) + "px";
    if (posMarker && map && v?.lat != null) { posMarker.setLatLng([v.lat, v.lon]); if (!map.hasLayer(posMarker)) posMarker.addTo(map); }
    else if (posMarker && map?.hasLayer(posMarker)) posMarker.remove();
  };
  card.addEventListener("pointermove", move);
  card.addEventListener("pointerleave", hide);
}
const t_ = (k) => t(k);

/** Werte der neuen Aktivitaet zur Zeit t (null in Pausen). */
function valuesAt(t) {
  const M = S.res.meta, R = S.res.recs;
  let lo = 0, hi = M.length - 1;
  if (t < M[0].t - 3 || t > M[hi].t + 3) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (M[m].t <= t) lo = m; else hi = m; }
  const i = Math.abs(M[lo].t - t) <= Math.abs(M[hi].t - t) ? lo : hi;
  if (Math.abs(M[i].t - t) > 5) return null;
  const r = R[i];
  // Pace ueber +-5 s mitteln
  let sp = 0, n = 0;
  for (let k = Math.max(0, i - 5); k <= Math.min(R.length - 1, i + 5); k++) {
    if (Math.abs(M[k].t - M[i].t) > 5) continue;
    const v = R[k].enhancedSpeed ?? R[k].speed; if (v != null) { sp += v; n++; }
  }
  const speed = n ? sp / n : null;
  return {
    fill: M[i].src === "fill", hr: r.heartRate ?? null,
    pace: speed > 0.8 ? 1000 / speed : null,
    alt: r.enhancedAltitude ?? r.altitude ?? null, dist: r.distance ?? null,
    lat: r.positionLat != null ? r.positionLat * 180 / 2 ** 31 : null,
    lon: r.positionLong != null ? r.positionLong * 180 / 2 ** 31 : null,
  };
}
