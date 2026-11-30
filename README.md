# Vidaro

A desktop YouTube downloader for Windows, macOS and Linux — built with
Tauri 2 (Rust) + React + TypeScript.

![version](https://img.shields.io/badge/version-2.4.0-00a8ff)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-00a8ff)

---

## Features

- **Single video, playlist or whole channel** — preview the list first, then pick what to download
- **Automatic numbering** — playlist order, or oldest → newest for channels: `001 - Video Name.mp4`
- **Full download manager** — queue, configurable concurrency, per-item pause/resume/cancel/retry, speed/size/ETA, history
- **Resumable downloads** — a download interrupted today continues from the same byte next week
- **Right-click menu** — open file, show in folder, copy link/title/path, pause, cancel, retry, remove
- **Formats** — MP4 from 360p to 4K, or MP3 with cover art and metadata
- **Folder layout** — `Downloads/YouTube Downloader/<playlist or channel>/` for batches, `.../Single Videos/` for one-offs
- **Two-level scheduler** — a global time window plus per-item schedules
- **Proxy** — off / system / manual (HTTP, HTTPS, SOCKS5, SOCKS5h)
- **Clipboard detection** — copying a YouTube link offers a one-click download
- **System tray** — closing the window keeps the app running
- **Hidden autostart** — Vidaro starts in the tray at boot without opening a window
- **Survives YouTube blocks** — import a session once (any browser, or a pasted `cookies.txt`; no browser needed afterwards), automatic retries, player-client rotation, and a connection self-test
- **Instant recognition** — the link type and id appear immediately, the title follows in about a second, and *Download now* skips the wait entirely
- **Dark / light / system themes** in a minimal, modern interface
- **Self-provisioning tools** — yt-dlp, ffmpeg and the Deno JavaScript runtime are fetched on first run, keeping the installer small
- **Browser extension** — send the current page to Vidaro from Chrome, Edge or Firefox
- **Signed automatic updates** — Vidaro checks the latest GitHub release, downloads the right package for your platform, verifies its signature and installs it with your consent

---

## Installation

Download the installer for your platform from the
[releases page](https://github.com/DashAkoul/vidaro/releases):

| Platform | File |
| --- | --- |
| Windows | `Vidaro_<version>_x64-setup.exe` (NSIS) or `Vidaro_<version>_x64_en-US.msi` |
| macOS | `Vidaro_<version>_universal.dmg` |
| Linux | `.AppImage` (any distro), `.deb` (Debian/Ubuntu/Mint/Kali), `.rpm` (Fedora/RHEL/openSUSE), `.pkg.tar.zst` (Arch/Manjaro), `.ebuild` (Gentoo), `.apk` (Alpine) |

yt-dlp and ffmpeg are **not** bundled. They are downloaded into the app data
folder on first run, or from **Settings → Download tools**.

Installed copies check GitHub Releases shortly after launch and every six hours.
The update card in **Settings → General** shows the new version and release notes;
nothing is installed until you press **Download and install**. Updates are signed
and verified against the public key embedded in the app.

---

## Screenshots

| | |
| --- | --- |
| ![The download queue, light theme](docs/screenshots/queue-light.png) | ![New download, dark theme](docs/screenshots/new-download-dark.png) |
| ![Settings organised into tabs](docs/screenshots/settings-tabs.png) | ![YouTube account — import or paste a session](docs/screenshots/youtube-account.png) |

---

## Browser extension

The extension adds a **Download with Vidaro** button to YouTube, a context-menu
entry, and a toolbar popup. It talks to the desktop app over native messaging;
if Vidaro is closed, the native host starts it and forwards the request.

### Extension screenshots

| Toolbar popup | In-page quality picker |
| --- | --- |
| ![The Vidaro toolbar popup on a YouTube video](docs/screenshots/extension-popup.webp) | ![The quality picker over a YouTube video](docs/screenshots/extension-picker.webp) |

![The Download with Vidaro button under a YouTube video title](docs/screenshots/extension-button.webp)

### How the connection works

```
extension  ──chrome.runtime.connectNative──▶  vidaro.exe --native-messaging
                                                     │  (headless relay)
                                                     ▼  127.0.0.1 + token
                                              Vidaro GUI process
```

The browser launches the executable as its native host. Because Vidaro is a
single-instance GUI app, that process must not open a window or take the
instance slot — it runs as a headless relay and forwards each message to the
running app over a loopback socket. Registration is automatic: on every start
the app writes the host manifest and points Chrome, Chromium, Edge, Brave,
Vivaldi, Opera and Firefox at it.

### Install (Chrome / Edge / Brave / Vivaldi / Opera)

Download `vidaro-extension-chromium-<version>.zip` from the latest release,
unzip it, then:

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select the `chrome` folder from the zip, or the
   bundled folder shown in **Settings → Browser extension**.

The manifest carries a fixed `key`, so the extension id stays
`noaejgifefjnfjjedhghmejpnfmmmkfb` regardless of where the folder lives. That id
is what the native host allow-list checks, so keep the folder anywhere — the
link keeps working.

> **Chrome Web Store:** upload
> `vidaro-extension-chrome-store-<version>.zip` (the Store rejects the
> development `key`). The Store assigns its own item id; add it to
> `CHROME_EXTENSION_IDS` in `src-tauri/src/features/ipc/registration.rs`, then
> rebuild the app. The keyed `chromium` zip above is the manual/enterprise
> package that keeps the fixed id.

### Install (Firefox)

Download `vidaro-extension-firefox-<version>.zip` from the latest release,
unzip it, then:

1. Open `about:debugging#/runtime/this-firefox`.
2. **Load Temporary Add-on** → pick `manifest.json` inside the `firefox`
   folder from the zip, or in the bundled folder shown in **Settings →
   Browser extension**.

Firefox identifies the extension as `vidaro@dashakoul.dev` (declared in
`browser_specific_settings`), which is the id the native host allow-list uses.
The package also declares AMO's `data_collection_permissions` for
`browsingActivity` and `websiteContent`: the current URL and title are handed
to the local Vidaro app, not to a remote server. It targets Firefox 140+ so the
built-in consent prompt is available.

### What it can do

| Action | Where |
| --- | --- |
| Download a video | The button next to the title (or any row button) → pick format & quality → **Add to queue** |
| Download a linked video | Right-click a link → **Download with Vidaro** |
| Pick quality / audio-only | The in-page picker modal, or the toolbar popup |
| Download a whole playlist | The “⬇ Vidaro — playlist” button on watch pages with a playlist, or on the playlist page |
| Download a whole channel | The “⬇ Vidaro — channel” button next to the channel tabs |
| Watch progress | The injected button shows live percentage and final state |
| Closed app | Clicking a button starts Vidaro and sends the download |
| Open the app | Popup → **Open in Vidaro App** |
| Verify the connection | App → Settings → **Browser extension** → Run connection test |

---

## Development

```bash
npm install
npm run tauri dev
```

Requires Node.js 20+, a Rust toolchain (rustup), and Visual Studio C++ Build
Tools on Windows.

```bash
npm run lint        # ESLint (flat config, TypeScript + React hooks)
npm test            # Vitest + Testing Library
npm run check       # TypeScript, no emit
```

### Build

```bash
npm run tauri build     # desktop installers + signed updater artifacts
npm run ext:build       # browser extension packages
npm run version:sync    # align every version to package.json
npm run version:check   # fail if a version copy has drifted
```

Desktop artifacts land in `src-tauri/target/release/bundle/`, extension
packages in `extensions/dist/`. Bundled builds sign the updater artifacts; set
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as described
in [Update signing](#update-signing), or use `--no-bundle` for a local compile
check. The release workflow builds `latest.json` from the signed artifacts and
publishes it with the installers.

---

## Architecture

```
src-tauri/src/
├── lib.rs                 composition root: state, plugins, commands, window
├── main.rs                entry point; detects native-host invocations
├── core/                  shared infrastructure
│   ├── config.rs          settings + ConfigStore (cache + atomic writes)
│   ├── paths.rs           application data layout
│   ├── process.rs         spawn helpers (no console window on Windows)
│   ├── filename.rs        name sanitising and path-traversal guards
│   ├── logging.rs         startup log + panic capture
│   ├── state.rs           typed access to Tauri managed state
│   ├── events.rs          shared event names
│   ├── error.rs           unified error type
│   └── plugin.rs          plugin trait + registry
└── features/              self-contained plugins
    ├── tools/             yt-dlp and ffmpeg (paths, install, update)
    ├── metadata/          list videos/playlists/channels without downloading
    ├── download/          queue, gate, runner, progress parser, scheduler
    ├── history/           completed downloads
    ├── settings/          settings commands + import/export
    ├── system/            tray, clipboard, autostart, window helpers
    └── ipc/               browser bridge: messages, relay, registration
```

Each feature is a self-contained plugin: it owns its state, registers its own
Tauri commands, and runs its own startup hook. `lib.rs` only wires them
together, so adding a capability never means editing unrelated modules.

```
src/
├── App.tsx                application shell
├── main.tsx               React entry point
├── lib/                   api, types, i18n, format, app/updater contexts, clipboard
├── components/            Sidebar, Topbar, StatusBar, ContextMenu, Toast
├── views/                 NewDownload, Queue, History, Settings
│   ├── queue/             row, group and grouping/menu model
│   └── settings/          one component per settings section
└── styles/app.css
```

```
extensions/
├── shared/                scripts and markup used by every browser
├── chrome/manifest.json   MV3 service worker + fixed key
├── firefox/manifest.json  MV3 event page + gecko id
├── build.mjs              assembles dist/chrome and dist/firefox
└── dist/                  generated packages (load these)
```

---

## Notes

- On networks where YouTube is filtered, configure a proxy in Settings.
- Release builds use `lto = false` because thin-LTO breaks linking of the
  `ring` crate on MSVC.
- The app writes `startup.log` next to its settings; it records each start and
  any panic, which is the fastest way to diagnose "it does not start".

---

## Code signing

Unsigned builds make Windows show "Windows protected your PC" and macOS refuse
to open the app without a manual override. The pipeline supports both signers
and stays unsigned when no credentials are configured.

**Windows** — add two repository secrets:

| Secret | Value |
| --- | --- |
| `WINDOWS_CERTIFICATE` | base64 of your `.pfx`, on a single line (`openssl base64 -A -in cert.pfx`) |
| `WINDOWS_CERTIFICATE_PASSWORD` | the `.pfx` password |

`src-tauri/sign-windows.ps1` is wired through `bundle.windows.signCommand` and
exits without signing when the secrets are absent, so local builds are
unaffected.

**macOS** — add `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`. The
workflow exports them only when `APPLE_CERTIFICATE` exists (an empty value would
make the bundler attempt an invalid signature); Tauri then signs and notarizes
the `.app` and `.dmg`.

### Update signing

In-app updates use a second, separate Minisign key pair. Generate it once and
keep the private key out of the repository:

```bash
npm run tauri -- signer generate -w ~/.tauri/vidaro.key
```

The public key goes into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.
Add the private key and its password as the repository secrets
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The workflow
uses them to sign the NSIS `.exe`, macOS `.app.tar.gz` and Linux `.AppImage`, then
publishes `latest.json` beside the installers. Losing the private key means
installed copies can no longer verify future updates; rotate it only together
with a new public key in a release users install manually.

---

## Troubleshooting

If a download fails with "Sign in to confirm you're not a bot", that is
YouTube challenging your network — the filter breaker / proxy you are on —
not a broken link. **Change the filter breaker or proxy first**: a different
server usually clears it within a minute, and **Settings → Reliability → Test
connection** verifies before you retry. Transient failures are retried
automatically, so many blocks also pass on their own.

If changing the filter breaker does not help — the block follows every server
you try, or you are on a network you cannot change — give Vidaro a signed-in
session once: Settings → YouTube account → **Import session from browser**
(Firefox is the only readable one on Windows) or **Paste cookies.txt**, and
afterwards no browser is needed at all. The details and every other symptom
are in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

---

## Privacy

Vidaro keeps downloads, history, settings and imported YouTube cookies on your
computer. The browser extension passes the current YouTube page address and
title only to the locally installed app over native messaging; no analytics or
telemetry is involved.

Read the full [privacy policy](https://dashakoul.github.io/vidaro/privacy.html)
(also available as [PRIVACY.md](PRIVACY.md)). Questions:
[akouldash@outlook.com](mailto:akouldash@outlook.com).

---

## Changelog

Every release and the exact changes in it are recorded in
[CHANGELOG.md](CHANGELOG.md).
