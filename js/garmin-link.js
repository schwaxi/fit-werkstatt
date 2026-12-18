// Verbindung zur Browser-Erweiterung "FIT-Werkstatt Garmin-Link" (Ordner extension/).
// Eine normale Webseite darf Garmin Connect nicht abfragen; die Erweiterung darf es mit deiner Anmeldung.
import { t, onLang } from "./i18n.js";
import { unzipFit } from "./zip.js";

let n = 0, version = undefined;
function ask(msg, timeout) {
  return new Promise((resolve) => {
    const rid = "r" + ++n + Date.now();
    const on = (e) => {
      if (e.source !== window || e.data?.fitw !== "res" || e.data.rid !== rid) return;
      window.removeEventListener("message", on); clearTimeout(to); resolve(e.data);
    };
    const to = setTimeout(() => { window.removeEventListener("message", on); resolve({ ok: false, error: "timeout" }); }, timeout);
    window.addEventListener("message", on);
    window.postMessage({ fitw: "req", rid, ...msg }, "*");
  });
}
/** Version der Erweiterung ("1.2.0") oder null, wenn nicht installiert. */
export async function extVersion() {
  if (version !== undefined && version !== null) return version;
  const r = await ask({ op: "ping" }, 700);
  version = r.ok ? r.version ?? "1.0.0" : null;
  return version;
}
const atLeast = (v, w) => { const a = v.split(".").map(Number), b = w.split(".").map(Number); for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); return true; };

/** Aktivitaetsnummer aus Link oder Zahl, sonst null. */
export function activityId(text) {
  const s = String(text).trim();
  const m = s.match(/activity\/(\d{5,15})/) ?? s.match(/^(\d{5,15})$/);
  return m ? m[1] : null;
}
export const fetchDetails = (id) => ask({ op: "details", id }, 60000);
export const fetchOriginal = (id) => ask({ op: "fit", id }, 90000);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function give(dropId, file) {
  const input = document.querySelector(`#${dropId} input[type=file]`);
  const dt = new DataTransfer(); dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event("change"));
}

/**
 * Link-Feld in die Karte `dropId` einbauen: Link einfuegen -> ueber die Erweiterung holen -> wie eine
 * gewaehlte Datei in dieses Feld geben. kind "fit" = eigenes Original, "details" = Aktivitaetsdetails (JSON).
 * Ohne Erweiterung bleibt das Feld versteckt; unter den Karten steht dann ein einziger Hinweis.
 */
export function mountLinkRow(dropId, kind) {
  const drop = document.getElementById(dropId);
  const row = document.createElement("div");
  row.className = "gl"; row.hidden = true;
  row.innerHTML = `<div class="gl-line"><input type="text" autocomplete="off" spellcheck="false"><button type="button" class="btn2"></button></div><small class="gl-msg"></small>`;
  drop.appendChild(row);
  // Klicks im Link-Feld sollen nicht die Dateiauswahl der Karte oeffnen
  row.addEventListener("click", (e) => { if (!e.target.closest("input,button,a")) e.preventDefault(); });
  const inp = row.querySelector("input"), btn = row.querySelector("button"), msg = row.querySelector(".gl-msg");
  const paint = () => {
    inp.placeholder = t("glPlaceholder"); btn.textContent = t("glGo");
    msg.innerHTML = msg.dataset.k ? t(msg.dataset.k, { id: esc(msg.dataset.v ?? "") }) : "";
  };
  const say = (k, v = "", cls = "") => { msg.dataset.k = k; msg.dataset.v = v; msg.className = "gl-msg " + cls; paint(); };
  onLang(paint); paint();
  extVersion().then((v) => {
    if (!v) return hint(drop.closest(".drops"));
    row.hidden = false;
    if (kind === "fit" && !atLeast(v, "1.2.0")) say("glOldExt", "", "err");
  });
  const go = async () => {
    const id = activityId(inp.value);
    if (!id) return say("glBadLink", "", "err");
    if (kind === "fit" && !atLeast((await extVersion()) ?? "0", "1.2.0")) return say("glOldExt", "", "err");
    btn.disabled = true; say("glLoading", id);
    const r = kind === "fit" ? await fetchOriginal(id) : await fetchDetails(id);
    btn.disabled = false;
    if (!r.ok) {
      const k = r.error === "login" ? "glLogin" : r.error === "not-found" ? (kind === "fit" ? "glNotOwn" : "glNotFound") : "glFail";
      return say(k, k === "glFail" ? r.error : id, "err");
    }
    try {
      let file;
      if (kind === "fit") {
        const raw = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0));
        const fit = await unzipFit(raw);
        if (!(fit.length > 12 && String.fromCharCode(...fit.subarray(8, 12)) === ".FIT"))
          return say("glFail", "kein FIT: " + new TextDecoder().decode(fit.subarray(0, 60)).replace(/\s+/g, " "), "err");
        file = new File([fit], `${id}.fit`);
      } else file = new File([JSON.stringify(r.json)], `garmin_${id}.json`, { type: "application/json" });
      say("", ""); inp.value = "";
      give(dropId, file);
    } catch (e) { say("glFail", String(e?.message ?? e), "err"); }
  };
  btn.addEventListener("click", go);
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
}

/** Ein Hinweis pro Bereich, wenn die Erweiterung fehlt. */
function hint(drops) {
  if (!drops || drops.nextElementSibling?.classList.contains("gl-hint")) return;
  const p = document.createElement("p");
  p.className = "gl-hint";
  const paint = () => (p.innerHTML = "🔗 " + t("glNoExt"));
  onLang(paint); paint();
  drops.after(p);
}
