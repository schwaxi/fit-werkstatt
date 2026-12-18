// Kleine SVG-Diagramme ohne Abhaengigkeiten.
const W = 1000;

function niceTicks(t0, t1, max = 8) {
  const span = t1 - t0;
  const steps = [60, 120, 300, 600, 900, 1800, 3600, 7200];
  const step = steps.find((s) => span / s <= max) ?? 7200;
  const out = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) out.push(t);
  return out;
}
const hhmm = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Zeitachse mit Ticks (SVG-Gruppe). */
export function timeAxis(t0, t1, y, x0 = 60, x1 = W - 10) {
  const X = (t) => x0 + (t - t0) / (t1 - t0) * (x1 - x0);
  return niceTicks(t0, t1).map((t) =>
    `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${y}" stroke="#eee"/>` +
    `<text x="${X(t)}" y="${y + 14}" font-size="11" fill="#646b73" text-anchor="middle">${hhmm(t)}</text>`).join("");
}

/**
 * Liniendiagramm.
 * opts: { t0, t1, height, series:[{pts:[[t,v]], color, width, dash, gap}], bands:[[a,b]], fmt:(v)=>str, invert,
 *         bg: { pts:[[t,v]], color, gap } }  (bg = Hintergrundflaeche mit eigener Skala, z. B. Hoehenprofil)
 */
export function lineChart(opts) {
  const { t0, t1, height = 170, series, bands = [], fmt = (v) => Math.round(v), invert = false } = opts;
  const x0 = 60, x1 = W - 10, y0 = 8, y1 = height - 22;
  const vals = series.flatMap((s) => s.pts.map((p) => p[1])).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return `<svg viewBox="0 0 ${W} ${height}"></svg>`;
  vals.sort((a, b) => a - b);
  let lo = vals[Math.floor(vals.length * 0.01)], hi = vals[Math.floor(vals.length * 0.99)];
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const X = (t) => x0 + (t - t0) / (t1 - t0) * (x1 - x0);
  const Y = (v) => { const f = (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo); return invert ? y0 + f * (y1 - y0) : y1 - f * (y1 - y0); };
  let svg = `<svg viewBox="0 0 ${W} ${height}" role="img">`;
  if (opts.bg?.pts?.length) {
    const bv = opts.bg.pts.map((p) => p[1]).filter((v) => v != null && Number.isFinite(v));
    if (bv.length) {
      const blo = Math.min(...bv), bhi = Math.max(...bv) + 1e-6;
      const BY = (v) => y1 - (v - blo) / (bhi - blo) * (y1 - y0) * 0.9;
      let d = "", start = null, prev = null;
      const close = () => { if (start != null) d += `L${X(prev).toFixed(1)} ${y1}L${X(start).toFixed(1)} ${y1}Z`; };
      for (const [t, v] of opts.bg.pts) {
        if (v == null || !Number.isFinite(v)) continue;
        if (prev == null || t - prev > (opts.bg.gap ?? 30)) { close(); d += `M${X(t).toFixed(1)} ${BY(v).toFixed(1)}`; start = t; }
        else d += `L${X(t).toFixed(1)} ${BY(v).toFixed(1)}`;
        prev = t;
      }
      close();
      svg += `<path d="${d}" fill="${opts.bg.color ?? "#9aa3ab"}" opacity=".16" stroke="none"/>`;
      svg += `<text x="${x1}" y="${y0 + 10}" font-size="10" fill="#8a929b" text-anchor="end">${opts.bg.label ?? ""} ${Math.round(blo)}–${Math.round(bhi)} m</text>`;
    }
  }
  for (const [a, b] of bands) svg += `<rect x="${X(a)}" y="${y0}" width="${Math.max(1, X(b) - X(a))}" height="${y1 - y0}" fill="#e8741a" opacity=".08"/>`;
  svg += timeAxis(t0, t1, y1, x0, x1);
  for (let k = 0; k <= 3; k++) {
    const v = lo + (hi - lo) * (k / 3), y = Y(v);
    svg += `<text x="${x0 - 6}" y="${y + 4}" font-size="11" fill="#646b73" text-anchor="end">${fmt(v)}</text>`;
  }
  for (const s of series) {
    let d = "", prev = null;
    for (const [t, v] of s.pts) {
      if (v == null || !Number.isFinite(v)) { prev = null; continue; }
      d += (prev == null || t - prev > (s.gap ?? 20) ? "M" : "L") + X(t).toFixed(1) + " " + Y(v).toFixed(1);
      prev = t;
    }
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 1.5}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} stroke-linejoin="round" opacity="${s.opacity ?? 1}"/>`;
  }
  return svg + "</svg>";
}

/** Gleitender Mittelwert ueber +-w Sekunden. */
export function smooth(pts, w = 10) {
  const out = [];
  let j0 = 0, j1 = 0, sum = 0, n = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = pts[i][0];
    while (j1 < pts.length && pts[j1][0] <= t + w) { if (pts[j1][1] != null) { sum += pts[j1][1]; n++; } j1++; }
    while (pts[j0][0] < t - w) { if (pts[j0][1] != null) { sum -= pts[j0][1]; n--; } j0++; }
    out.push([t, n && pts[i][1] != null ? sum / n : null]);
  }
  return out;
}
