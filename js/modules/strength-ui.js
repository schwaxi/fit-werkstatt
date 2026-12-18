// Oberflaeche fuer den Baustein "Krafttraining": eine Zeile pro Satz bzw. Pause.
import { mountLinkRow } from "../garmin-link.js";
import { expandZips } from "../zip.js";
import { t, getLang, onLang } from "../i18n.js";
import { readFit, writeFit } from "../fit-io.js";
import { strengthFromFit, setExercise, setValue, setType, splitSet, mergeSets, stats, hrOf, buildStrength, CATEGORIES, exName } from "./strength-edit.js";

const CAT_DE = {
  benchPress: "Bankdrücken", calfRaise: "Wadenheben", cardio: "Cardio", carry: "Tragen", chop: "Holzhacker", core: "Rumpf", crunch: "Crunch",
  curl: "Bizepscurl", deadlift: "Kreuzheben", flye: "Fliegende", hipRaise: "Hüftheben", hipStability: "Hüftstabilität", hipSwing: "Kettlebell-Swing",
  hyperextension: "Rückenstrecker", lateralRaise: "Seitheben", legCurl: "Beinbeuger", legRaise: "Beinheben", lunge: "Ausfallschritt",
  olympicLift: "Olympisches Heben", plank: "Unterarmstütz (Plank)", plyo: "Plyometrie", pullUp: "Klimmzug", pushUp: "Liegestütz", row: "Rudern",
  shoulderPress: "Schulterdrücken", shoulderStability: "Schulterstabilität", shrug: "Schulterheben", sitUp: "Sit-up", squat: "Kniebeuge",
  totalBody: "Ganzkörper", tricepsExtension: "Trizeps / Dips", warmUp: "Aufwärmen", run: "Laufen", bike: "Rad", cardioSensors: "Cardio (Sensoren)",
  move: "Bewegung", pose: "Pose", bandedExercises: "Bandübungen", battleRope: "Battle Rope", elliptical: "Crosstrainer", floorClimb: "Bodenklettern",
  indoorBike: "Indoor-Rad", indoorRow: "Rudergerät", ladder: "Koordinationsleiter", sandbag: "Sandsack", sled: "Schlitten", sledgeHammer: "Vorschlaghammer",
  stairStepper: "Stepper", suspension: "Schlingentrainer", tire: "Reifen", runIndoor: "Laufband", bikeOutdoor: "Rad (draußen)",
};
const pretty = (s) => s.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/([0-9])([A-Za-z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const catName = (c) => (c ? (getLang() === "de" ? CAT_DE[c] ?? pretty(c) : pretty(c)) : t("krUnknown"));
const fullName = (c, s) => { const n = exName(c, s); return n ? `${catName(c)} › ${pretty(n)}` : catName(c); };

const K = { fit: null, name: "", orig: null, st: null, undo: [], sel: new Set(), anchor: null, markNew: true, q: "" };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const loc = () => (getLang() === "de" ? "de-AT" : "en-GB");
const fmtDur = (s) => { s = Math.round(s ?? 0); const m = Math.floor(s / 60); return m + ":" + String(s % 60).padStart(2, "0"); };
const fmtClock = (s) => new Date(s * 1000).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" });
const fmtKg = (v) => (v ? v.toLocaleString(loc(), { maximumFractionDigits: 1 }) + " kg" : "");

export function initStrength() {
  mountLinkRow(document.querySelector("#drop-kraft").closest(".drops"), "drop-kraft", "fit", "glLabelMine");
  const el = $("#drop-kraft"), input = $("input", el);
  const take = (f) => f && load(f);
  input.addEventListener("change", () => take(input.files[0]));
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); take(e.dataTransfer.files[0]); });
  onLang(() => K.st && render());
  document.addEventListener("keydown", (e) => {
    if (!K.st || $("#tab-strength").hidden || e.target.closest("input,select,textarea")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if (e.key === "Escape") { K.sel.clear(); render(); }
  });
}

async function load(file) {
  const err = $("#kraft-error");
  err.hidden = true;
  try {
    file = (await expandZips([file]))[0];
    const fit = readFit(new Uint8Array(await file.arrayBuffer()));
    K.fit = fit; K.name = file.name.replace(/\.fit$/i, "");
    K.orig = strengthFromFit(fit); K.st = K.orig; K.undo = []; K.sel.clear(); K.anchor = null;
    const st = $(".drop-state", $("#drop-kraft")); st.removeAttribute("data-i18n");
    st.textContent = "✓ " + file.name; $("#drop-kraft").classList.add("done");
    $("#kraft-work").hidden = false;
    render();
  } catch (e) {
    const m = String(e?.message ?? e);
    err.textContent = m === "not-fit" ? t("errNotFit") : m === "zip" || m === "zip-no-fit" ? t("errZip") : m === "not-strength" ? t("errNotStrength") : t("errGeneric", { m });
    err.hidden = false;
    $("#kraft-work").hidden = true;
  }
}

function apply(fn, keepSel = true) {
  const next = fn(K.st);
  if (next === K.st) return;
  K.undo.push(K.st); K.st = next;
  if (!keepSel || K.st.sets.length !== K.undo.at(-1).sets.length) K.sel.clear();
  render();
}
function undo() { if (K.undo.length) { K.st = K.undo.pop(); K.sel.clear(); render(); } }
const selIdx = () => [...K.sel].sort((a, b) => a - b);
const contiguous = (idx) => idx.length > 1 && idx.at(-1) - idx[0] === idx.length - 1;

function action(a, el) {
  const idx = selIdx();
  if (a === "undo") return undo();
  if (a === "reset") { if (K.st !== K.orig) { K.undo.push(K.st); K.st = K.orig; K.sel.clear(); render(); } return; }
  if (a === "none") { K.sel.clear(); return render(); }
  if (!idx.length) return;
  if (a === "ex") return apply((s) => setExercise(s, idx, el.dataset.cat || null, el.dataset.sub === "" || el.dataset.sub == null ? null : Number(el.dataset.sub)));
  if (a === "reps") { const v = $("#kr-reps").value; return apply((s) => setValue(s, idx, "reps", v === "" ? null : Math.max(0, Math.round(Number(v))))); }
  if (a === "weight") { const v = $("#kr-weight").value.replace(",", "."); return apply((s) => setValue(s, idx, "weight", v === "" ? 0 : Math.max(0, Number(v)))); }
  if (a === "same") {
    const f = K.st.sets[idx[0]];
    K.sel = new Set(K.st.sets.map((x, i) => (x.type === "active" && x.cat === f.cat && x.sub === f.sub ? i : -1)).filter((i) => i >= 0));
    return render();
  }
  if (a === "split") { const n = Number($("#kr-n").value) || 2; return apply((s) => idx.slice().reverse().reduce((z, i) => splitSet(z, i, n), s), false); }
  if (a === "merge" && contiguous(idx)) return apply((s) => mergeSets(s, idx[0], idx.at(-1)), false);
  if (a === "rest") return apply((s) => setType(s, idx, "rest"), false);
  if (a === "active") return apply((s) => setType(s, idx, "active"));
}

function exerciseResults() {
  const q = K.q.trim().toLowerCase();
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const out = [];
  for (const c of CATEGORIES) {
    const cn = catName(c.cat);
    const cands = [{ sub: null, label: cn }, ...c.names.map((n) => ({ sub: n.sub, label: `${cn} › ${pretty(n.name)}` }))];
    for (const x of cands) {
      const hay = (x.label + " " + c.cat + " " + (x.sub != null ? exName(c.cat, x.sub) : "")).toLowerCase();
      if (words.every((w) => hay.includes(w))) out.push({ cat: c.cat, ...x });
      if (out.length >= 60) return out;
    }
  }
  return out;
}

function render() {
  const st = K.st, tot = stats(st), o = stats(K.orig);
  const idx = selIdx(), first = st.sets[idx[0]];
  const s0 = K.fit.by.sessionMesgs[0];
  const maxDur = Math.max(...st.sets.map((x) => x.dur), 1);
  let no = 0;
  const rows = st.sets.map((x, i) => {
    const act = x.type === "active"; if (act) no++;
    const h = hrOf(st, x);
    return `<div class="kr-row ${act ? "" : "rest"} ${K.sel.has(i) ? "sel" : ""}" data-i="${i}">
      <span class="no">${act ? no : ""}</span>
      <span class="tm">${fmtClock(x.start)}</span>
      <span class="ex" title="${act ? esc(fullName(x.cat, x.sub)) : ""}">${act ? esc(fullName(x.cat, x.sub)) + (x.exEdited ? ' <em class="chg">✎</em>' : "") : esc(t("swRest"))}</span>
      <span class="rp">${act ? (x.reps ?? "–") + " ×" : ""}</span>
      <span class="wt">${act ? fmtKg(x.weight) : ""}</span>
      <span class="track"><span class="bar ${act ? "kr-act" : "st-idle"}" style="width:${(x.dur / maxDur) * 100}%"></span></span>
      <span class="du">${fmtDur(x.dur)}</span>
      <span class="hr">${h ? "♥ " + h.avg : ""}</span>
    </div>`;
  }).join("");

  const tiles = [
    [t("swDate"), new Date(st.sets[0].start * 1000).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" })],
    [t("swTime"), fmtDur(s0.totalTimerTime)], [t("krSets"), tot.sets], [t("krReps"), tot.reps],
    [t("krActive"), fmtDur(tot.activeTime)], [t("krVolume"), tot.volume ? Math.round(tot.volume) + " kg" : "–"], [t("avgHr"), s0.avgHeartRate ?? "–"],
  ];
  const exTable = (s) => s.exercises.map((e) => `<tr><td>${esc(fullName(e.cat, e.sub))}</td><td>${e.sets}</td><td>${e.reps}</td></tr>`).join("");
  const res = exerciseResults();
  const alts = first && first.type === "active" ? (K.orig.sets[first.src]?.alt ?? []).filter((a) => a.cat && a.cat !== "unknown") : [];
  const dis = idx.length ? "" : "disabled";

  $("#kraft-work").innerHTML = `
    <div class="card"><div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div></div>
    <div class="sw-grid">
      <div class="card">
        <h2>${esc(t("krSetsTitle"))}</h2>
        <p class="hint">${esc(t("krHint"))}</p>
        <div class="kr-list" id="kr-list">${rows}</div>
      </div>
      <div class="sw-side">
        <div class="card sw-tools">
          <h3>${esc(t("swSelection"))}</h3>
          <p class="sw-selinfo">${idx.length ? esc(t("krSelInfo", { n: idx.length })) + (first?.type === "active" ? ` · ${esc(fullName(first.cat, first.sub))}` : "") : esc(t("swNoSel"))}</p>
          <label class="kr-lbl">${esc(t("krExercise"))}</label>
          <input id="kr-q" type="search" placeholder="${esc(t("krSearch"))}" value="${esc(K.q)}" ${dis}>
          ${alts.length ? `<div class="kr-alts"><small>${esc(t("krWatchAlt"))}</small>${alts.map((a) => `<button class="mini" data-a="ex" data-cat="${a.cat}" data-sub="${a.sub ?? ""}">${esc(fullName(a.cat, a.sub))}</button>`).join("")}</div>` : ""}
          <div class="kr-res" id="kr-res">${res.map((r) => `<button data-a="ex" data-cat="${r.cat}" data-sub="${r.sub ?? ""}" ${dis}>${esc(r.label)}</button>`).join("") || (K.q.trim().length >= 2 ? `<small>${esc(t("krNoHit"))}</small>` : "")}</div>
          <div class="sw-row"><input id="kr-reps" type="number" min="0" step="1" placeholder="${esc(t("krReps"))}" value="${first?.type === "active" ? first.reps ?? "" : ""}" ${dis}><button class="btn2" data-a="reps" ${dis}>${esc(t("krSetReps"))}</button></div>
          <div class="sw-row"><input id="kr-weight" type="text" inputmode="decimal" placeholder="kg" value="${first?.type === "active" && first.weight ? first.weight : ""}" ${dis}><button class="btn2" data-a="weight" ${dis}>${esc(t("krSetWeight"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="same" ${first?.type === "active" ? "" : "disabled"}>${esc(t("krSame"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="split" ${dis}>✂ ${esc(t("swSplit"))}</button><input id="kr-n" type="number" min="2" max="10" value="2"> <span>${esc(t("krParts"))}</span></div>
          <div class="sw-row"><button class="btn2" data-a="merge" ${contiguous(idx) ? "" : "disabled"}>⧉ ${esc(t("swMerge"))}</button>
            <button class="btn2" data-a="rest" ${dis}>⏸ ${esc(t("krToRest"))}</button><button class="btn2" data-a="active" ${dis}>▶ ${esc(t("krToSet"))}</button></div>
          <div class="sw-row"><button class="btn2" data-a="none" ${dis}>${esc(t("swClearSel"))}</button>
            <button class="btn2" data-a="undo" ${K.undo.length ? "" : "disabled"}>↶ ${esc(t("swUndo"))}</button>
            <button class="btn2" data-a="reset" ${K.st !== K.orig ? "" : "disabled"}>${esc(t("swReset"))}</button></div>
        </div>
        <div class="card">
          <h3>${esc(t("result"))}</h3>
          <table class="res">
            <tr><th></th><th>${esc(t("before"))}</th><th>${esc(t("after"))}</th></tr>
            <tr><td>${esc(t("krSets"))}</td><td>${o.sets}</td><td class="new">${tot.sets}</td></tr>
            <tr><td>${esc(t("krReps"))}</td><td>${o.reps}</td><td class="new">${tot.reps}</td></tr>
            <tr><td>${esc(t("krActive"))}</td><td>${fmtDur(o.activeTime)}</td><td class="new">${fmtDur(tot.activeTime)}</td></tr>
          </table>
          <table class="res kr-ex"><tr><th>${esc(t("krExercise"))}</th><th>${esc(t("krSets"))}</th><th>${esc(t("krReps"))}</th></tr>${exTable(tot)}</table>
          <label class="opt"><input type="checkbox" id="kr-new" ${K.markNew ? "checked" : ""}> ${esc(t("optNew"))}</label>
          <p><button class="btn" id="kr-dl">⬇ ${esc(t("download"))}</button></p>
          <ol class="howto"><li>${esc(t("howto1"))}</li><li>${esc(t("howto2"))}</li><li>${esc(t("howto3"))}</li></ol>
          <p class="note">${esc(t("krNote"))}</p>
        </div>
      </div>
    </div>`;

  $("#kr-list").addEventListener("click", (e) => {
    const row = e.target.closest(".kr-row"); if (!row) return;
    const i = Number(row.dataset.i);
    if (e.shiftKey && K.anchor != null) {
      const [a, b] = [Math.min(K.anchor, i), Math.max(K.anchor, i)];
      if (!(e.ctrlKey || e.metaKey)) K.sel.clear();
      for (let k = a; k <= b; k++) K.sel.add(k);
    } else if (e.ctrlKey || e.metaKey) { K.sel.has(i) ? K.sel.delete(i) : K.sel.add(i); K.anchor = i; }
    else { if (K.sel.size === 1 && K.sel.has(i)) K.sel.clear(); else K.sel = new Set([i]); K.anchor = i; }
    render();
  });
  document.querySelectorAll("#kraft-work [data-a]").forEach((b) => (b.onclick = () => action(b.dataset.a, b)));
  const q = $("#kr-q");
  q.oninput = () => {
    K.q = q.value; const pos = q.selectionStart; render();
    const q2 = $("#kr-q"); q2.focus(); q2.setSelectionRange(pos, pos);
  };
  $("#kr-new").onchange = (e) => (K.markNew = e.target.checked);
  $("#kr-dl").onclick = () => {
    const bytes = writeFit(buildStrength(K.fit, K.st, { markNew: K.markNew }).list);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${K.name || "krafttraining"}_werkstatt.fit` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
}
