#!/usr/bin/env node
/**
 * Build the Tauri updater manifest that is published next to the installers.
 *
 *   node scripts/latest-json.mjs 2.4.0 v2.4.0 artifacts latest.json
 *
 * The manifest points at signed artifacts from the release. The updater checks
 * these signatures against the public key compiled into tauri.conf.json.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [version, tag, artifactDir = "artifacts", output = "latest.json"] = process.argv.slice(2);
if (!version || !tag) {
  console.error("Usage: node scripts/latest-json.mjs <version> <tag> [artifacts] [output]");
  process.exit(1);
}

const repository = process.env.GITHUB_REPOSITORY || "DashAkoul/vidaro";

function walk(dir) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

const files = walk(artifactDir);
const select = (pattern, preferred) => {
  const matches = files.filter((file) => pattern.test(basename(file)));
  return matches.find((file) => preferred && preferred.test(basename(file))) ?? matches[0];
};

function signed(asset) {
  if (!asset) return null;
  const signatureFile = `${asset}.sig`;
  if (!existsSync(signatureFile)) {
    throw new Error(`missing signature for ${basename(asset)}`);
  }
  return {
    url: `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(basename(asset))}`,
    signature: readFileSync(signatureFile, "utf8").trim(),
  };
}

const windows = signed(select(/\.exe$/i, /setup\.exe$/i));
const macos = signed(select(/\.app\.tar\.gz$/i));
const linux = signed(select(/\.AppImage$/i));

if (!windows && !macos && !linux) {
  throw new Error(`no updater artifacts found under ${artifactDir}`);
}

const platforms = {};
if (windows) platforms["windows-x86_64"] = windows;
if (macos) {
  // The macOS build is universal; publish the same signed archive for both
  // architectures so the plugin finds a target on Intel and Apple silicon.
  platforms["darwin-x86_64"] = macos;
  platforms["darwin-aarch64"] = macos;
}
if (linux) platforms["linux-x86_64"] = linux;

const manifest = {
  version,
  notes: `Release details: https://github.com/${repository}/releases/tag/${tag}`,
  pub_date: new Date().toISOString(),
  platforms,
};

writeFileSync(output, JSON.stringify(manifest, null, 2) + "\n");
console.log(`Wrote ${output} for ${version} (${Object.keys(platforms).join(", ")}).`);
