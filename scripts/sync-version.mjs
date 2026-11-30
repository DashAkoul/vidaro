#!/usr/bin/env node
/**
 * Keep every declared version in step with package.json.
 *
 *   node scripts/sync-version.mjs             # align to package.json
 *   node scripts/sync-version.mjs 2.4.0       # bump package.json and everything else
 *   node scripts/sync-version.mjs --check     # fail when a copy has drifted (CI)
 *
 * The Tauri bundle identifier is deliberately not touched: it is the existing
 * data-directory and autostart label for every installed copy.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const check = args.includes("--check");
const requested = args.find((arg) => !arg.startsWith("--"));
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const packagePath = join(root, "package.json");
const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
const target = requested ?? pkg.version;

if (!semver.test(target)) {
  console.error(`Invalid version "${target}". Expected MAJOR.MINOR.PATCH.`);
  process.exit(1);
}

const changes = [];

function save(path, next) {
  const current = readFileSync(path, "utf8");
  if (current === next) return;
  changes.push(relative(root, path));
  if (!check) writeFileSync(path, next);
}

function json(path, mutate) {
  const raw = readFileSync(path, "utf8");
  const data = JSON.parse(raw);
  const before = JSON.stringify(data);
  mutate(data);
  if (JSON.stringify(data) === before) return;
  save(path, JSON.stringify(data, null, 2) + "\n");
}

json(packagePath, (data) => {
  data.version = target;
});

json(join(root, "package-lock.json"), (data) => {
  data.version = target;
  if (data.packages?.[""]) data.packages[""].version = target;
});

json(join(root, "src-tauri", "tauri.conf.json"), (data) => {
  data.version = target;
});

for (const browser of ["chrome", "firefox"]) {
  json(join(root, "extensions", browser, "manifest.json"), (data) => {
    data.version = target;
  });
}

function text(path, transform) {
  const raw = readFileSync(path, "utf8");
  save(path, transform(raw));
}

text(join(root, "src-tauri", "Cargo.toml"), (raw) =>
  raw.replace(/(\[package\][\s\S]*?\nversion = ")[^"]+(")/, `$1${target}$2`),
);

text(join(root, "src-tauri", "Cargo.lock"), (raw) =>
  raw.replace(/(name = "vidaro"\nversion = ")[^"]+(")/, `$1${target}$2`),
);

text(join(root, "README.md"), (raw) =>
  raw.replace(/version-\d+\.\d+\.\d+/, `version-${target}`),
);

const expected = [
  "package.json",
  "package-lock.json",
  "src-tauri/Cargo.toml",
  "src-tauri/Cargo.lock",
  "src-tauri/tauri.conf.json",
  "extensions/chrome/manifest.json",
  "extensions/firefox/manifest.json",
  "README.md",
];

if (check) {
  if (changes.length > 0) {
    console.error(`Versions are out of sync (expected ${target}):`);
    for (const file of changes) console.error(`  - ${file}`);
    process.exit(1);
  }
  console.log(`All ${expected.length} version locations are ${target}.`);
} else if (changes.length > 0) {
  console.log(`Synced ${changes.length} file(s) to ${target}:`);
  for (const file of changes) console.log(`  - ${file}`);
} else {
  console.log(`Everything is already at ${target}.`);
}
