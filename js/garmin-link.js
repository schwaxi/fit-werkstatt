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
 * Link-Zeile einbauen: Link einfuegen -> ueber die Erweiterung holen -> wie eine gewaehlte Datei
 * in das Feld `dropId` geben. kind "fit" = eigenes Original, "details" = Aktivitaetsdetails (JSON).
 */
export function mountLinkRow(after, dropId, kind, labelKey) {
  const row = document.createElement("div");
  row.className = "gl";
  row.innerHTML = `<span class="gl-lab">🔗 <span data-i18n="${labelKey}"></span></span>
    <input type="text" placeholder="https://connect.garmin.com/app/activity/…" autocomplete="off" spellcheck="false">
    <button class="btn2" data-i18n="glGo"></button><small class="gl-msg"></small>`;
  after.after(row);
  const inp = row.querySelector("input"), btn = row.querySelector("button"), msg = row.querySelector(".gl-msg"), lab = row.querySelector(".gl-lab span");
  const paint = () => { lab.textContent = t(labelKey); btn.textContent = t("glGo"); if (msg.dataset.k) msg.innerHTML = t(msg.dataset.k, { id: esc(msg.dataset.v ?? "") }); };
  const say = (k, v = "", cls = "") => { msg.dataset.k = k; msg.dataset.v = v; msg.className = "gl-msg " + cls; paint(); };
  onLang(paint); paint();
  extVersion().then((v) => say(!v ? "glNoExt" : kind === "fit" && !atLeast(v, "1.2.0") ? "glOldExt" : "glReady", "", v ? "" : "hint"));
  const go = async () => {
    const id = activityId(inp.value);
    if (!id) return say("glBadLink", "", "err");
    const v = await extVersion();
    if (!v) return say("glNoExt", "", "hint");
    if (kind === "fit" && !atLeast(v, "1.2.0")) return say("glOldExt", "", "err");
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
        file = new File([await unzipFit(raw)], `${id}.fit`);
      } else file = new File([JSON.stringify(r.json)], `garmin_${id}.json`, { type: "application/json" });
      say("glDone", id, "ok");
      give(dropId, file);
    } catch (e) { say("glFail", String(e?.message ?? e), "err"); }
  };
  btn.addEventListener("click", go);
  inp.addEventListener("keydown", (e) => e.key === "Enter" && go());
}
