// ZIP-Dateien (z. B. "Original exportieren" aus Garmin Connect) direkt im Browser auspacken.
const isZip = (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isFit = (b) => b.length > 12 && String.fromCharCode(...b.subarray(8, 12)) === ".FIT";

/** Alle Dateien eines ZIP mit passender Endung: [{ name, data }] */
export async function unzip(b, re = /\.(fit|gpx|json)$/i) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("zip");
  let p = dv.getUint32(e + 16, true);
  for (let k = dv.getUint16(e + 10, true); k > 0; k--) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!re.test(name)) continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const data = b.subarray(start, start + size);
    if (method === 0) out.push({ name: name.split("/").pop(), data });
    else if (method === 8) out.push({ name: name.split("/").pop(), data: new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()) });
  }
  return out;
}

/** Garmin-Original (ZIP mit FIT oder direkt FIT) -> FIT-Bytes. */
export async function unzipFit(b) {
  if (isFit(b) || !isZip(b)) return b;
  const f = (await unzip(b, /\.fit$/i))[0];
  if (!f) throw new Error("zip-no-fit");
  return f.data;
}

/** Datei-Liste: ZIPs durch die enthaltenen FIT/GPX/JSON-Dateien ersetzen. */
export async function expandZips(files) {
  const out = [];
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    if (!/\.zip$/i.test(f.name) && !isZip(head)) { out.push(f); continue; }
    const items = await unzip(new Uint8Array(await f.arrayBuffer()));
    if (!items.length) throw new Error("zip-no-fit");
    out.push(...items.map((x) => new File([x.data], x.name)));
  }
  return out;
}
