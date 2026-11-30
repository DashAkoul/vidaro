/**
 * Zip the built extension packages for distribution.
 *
 * Produces one zip per package in `extensions/dist/`:
 *   - `vidaro-extension-chromium-<version>.zip` (Chrome, Edge, Brave,
 *     Vivaldi, Opera, Chromium — all load the same package)
 *   - `vidaro-extension-firefox-<version>.zip`
 *
 *   node extensions/build.mjs && node extensions/zip.mjs
 */

import { writeFileSync } from "node:fs";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "dist");

/** Collect every file under `root` as {abs, rel} pairs, sorted for stable zips. */
async function walk(root, rel = "") {
  const out = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const abs = join(root, entry.name);
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await walk(abs, relPath)));
    else out.push({ abs, rel: relPath });
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}

/** Standard CRC-32 table, kept local so the script also runs on Node 20. */
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data) {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Minimal deterministic STORE zip writer. Extensions are tiny, compression is
 * not worth a native dependency, and no extra package keeps the build honest.
 */
async function zip(files, transform = (_rel, data) => data) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = Buffer.from(file.rel, "utf8");
    const data = transform(
      file.rel,
      Buffer.from(await readFile(file.abs)),
    );
    const crc = crc32(data) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 name flag
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0, 12); // date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([header, name]));

    offset += 30 + name.length + data.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

async function writeZip(folder, out, stripKey = false) {
  const files = await walk(folder);
  const blob = await zip(files, (rel, data) => {
    if (!stripKey || rel !== "manifest.json") return data;
    const manifest = JSON.parse(data.toString("utf8"));
    delete manifest.key;
    return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  });
  await rm(out, { force: true });
  writeFileSync(out, blob);
  const size = (await stat(out)).size;
  console.log(`  ${out}  (${(size / 1024).toFixed(0)} kB)`);
}

for (const browser of ["chrome", "firefox"]) {
  const label = browser === "chrome" ? "chromium" : "firefox";
  const manifest = JSON.parse(
    await readFile(join(dist, browser, "manifest.json"), "utf8"),
  );
  const out = join(dist, `vidaro-extension-${label}-${manifest.version}.zip`);
  await writeZip(join(dist, browser), out);

  if (browser === "chrome") {
    // The Chrome Web Store rejects the development "key" field. It assigns
    // its own item id, so the store upload needs a keyless copy.
    const store = join(
      dist,
      `vidaro-extension-chrome-store-${manifest.version}.zip`,
    );
    await writeZip(join(dist, browser), store, true);
  }
}
