import { applyStatic, setLang, getLang, onLang } from "./i18n.js";
import { initRun } from "./modules/run-ui.js";
import { initSwim } from "./modules/swim-ui.js";
import { initStrength } from "./modules/strength-ui.js";
import { initMulti } from "./modules/multi-ui.js";
import { initClean } from "./modules/clean-ui.js";

function markLang() {
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === getLang()));
}
document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
onLang(markLang);

document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === tab));
  document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + tab.dataset.tab));
  const bar = tab.parentElement; // auf dem Handy den Reiter ganz ins Bild schieben
  if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: bar.scrollLeft + tab.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
}));

document.documentElement.lang = getLang();
applyStatic();
markLang();
initRun();
initSwim();
initStrength();
initMulti();
initClean();
