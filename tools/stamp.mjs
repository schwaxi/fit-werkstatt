// Versionsstempel: haengt an alle eigenen JS-/CSS-Dateien in index.html "?v=<Inhalts-Hash>" an
// (Import-Map fuer die Module), damit Browser nach einem Update nie alte und neue Dateien mischen.
// Aufruf vor jedem Commit: node tools/stamp.mjs
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hash = (f) => crypto.createHash("sha1").update(fs.readFileSync(path.join(root, f))).digest("hex").slice(0, 8);
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(d + "/" + e.name) : e.name.endsWith(".js") ? [d + "/" + e.name] : []));

const imports = { "@garmin/fitsdk": "https://cdn.jsdelivr.net/npm/@garmin/fitsdk@21.223.0/src/index.js" };
for (const f of walk("js").sort()) imports["./" + f] = "./" + f + "?v=" + hash(f);

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const map = `<script type="importmap">\n${JSON.stringify({ imports }, null, 2).replace(/^/gm, "    ")}\n  </script>`;
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, map);
html = html.replace(/href="css\/style\.css(\?v=[0-9a-f]+)?"/, `href="css/style.css?v=${hash("css/style.css")}"`);
html = html.replace(/src="js\/app\.js(\?v=[0-9a-f]+)?"/, `src="${imports["./js/app.js"]}"`.replace('src="./', 'src="'));
fs.writeFileSync(path.join(root, "index.html"), html);
console.log("index.html gestempelt:", Object.keys(imports).length - 1, "Module");
