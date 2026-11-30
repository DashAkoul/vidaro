import { useEffect, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";

import { useApp } from "../lib/app-context";
import {
  binariesStatus,
  describeError,
  ensureBinaries,
  exportData,
  importBrowserCookies,
  importData,
  openBrowserLogin,
  saveCookiesText,
  sessionStatus,
  onToolsProgress,
  openToolsFolder,
  testConnection,
  updateYtdlp,
  extensionStatus,
  extensionSelfTest,
  revealPath,
} from "../lib/api";
import { useI18n } from "../lib/i18n";
import { copyText } from "../lib/clipboard";
import type {
  ConnectionReport,
  ExtensionSelfTest,
  ExtensionStatus,
  SessionStatus,
  ToolsProgress,
} from "../lib/types";

/// The nine settings sections grouped into six tabs, in display order.
const GROUPS = [
  { id: "general", label: "settingsTabGeneral" },
  { id: "youtube", label: "settingsTabYouTube" },
  { id: "network", label: "settingsTabNetwork" },
  { id: "tools", label: "settingsTabTools" },
  { id: "downloads", label: "settingsTabDownloads" },
  { id: "data", label: "settingsTabData" },
  { id: "extension", label: "settingsTabExtension" },
] as const;

type SettingsGroup = (typeof GROUPS)[number]["id"];

/// Chromium-based browsers encrypt their cookie store with an app-bound key.
const APP_BOUND_BROWSERS = [
  "chrome",
  "chromium",
  "edge",
  "brave",
  "vivaldi",
  "opera",
];

export default function Settings() {
  const { t } = useI18n();
  const { settings, updateSettings, tools, setTools } = useApp();

  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ToolsProgress | null>(null);
  const [report, setReport] = useState<ConnectionReport | null>(null);
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [group, setGroup] = useState<SettingsGroup>("general");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [ext, setExt] = useState<ExtensionStatus | null>(null);
  const [selfTest, setSelfTest] = useState<ExtensionSelfTest | null>(null);
  const [pasteText, setPasteText] = useState("");
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    sessionStatus()
      .then(setSession)
      .catch(() => undefined);
    extensionStatus()
      .then(setExt)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const subscription = onToolsProgress(setProgress);
    return () => {
      subscription.then((off) => off()).catch(() => undefined);
    };
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  function flash(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
  }

  async function chooseFolder() {
    const picked = await open({ directory: true, multiple: false });
    if (typeof picked === "string" && picked) {
      updateSettings({ defaultDir: picked });
      flash(t("saved"));
    }
  }

  async function refreshTools() {
    try {
      setTools(await binariesStatus());
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function installTools() {
    setBusy("install");
    setError(null);
    try {
      setTools(await ensureBinaries());
      flash(t("saved"));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  async function updateTools() {
    setBusy("update");
    setError(null);
    try {
      await updateYtdlp();
      await refreshTools();
      flash(t("saved"));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  async function chooseCookies() {
    const picked = await open({
      multiple: false,
      filters: [{ name: "cookies.txt", extensions: ["txt"] }],
    });
    if (typeof picked === "string" && picked) {
      updateSettings({ cookiesMode: "file", cookiesFile: picked });
      flash(t("saved"));
    }
  }

  async function importSession() {
    setBusy("session");
    setError(null);
    try {
      const next = await importBrowserCookies(settings.cookiesBrowser);
      setSession(next);
      flash(t("saved"));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function savePastedCookies() {
    setBusy("paste");
    setError(null);
    try {
      const next = await saveCookiesText(pasteText);
      setSession(next);
      setPasteOpen(false);
      setPasteText("");
      flash(t("saved"));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function runConnectionTest() {
    setBusy("test");
    setError(null);
    setReport(null);
    try {
      setReport(await testConnection());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function runSelfTest() {
    setBusy("selftest");
    setSelfTest(null);
    try {
      setSelfTest(await extensionSelfTest());
    } catch (e) {
      setSelfTest({ ok: false, detail: describeError(e) });
    } finally {
      setBusy(null);
    }
  }

  async function copyExtension(value: string) {
    if (await copyText(value)) flash(t("saved"));
  }

  async function showExtensionFolder(path: string) {
    try {
      await revealPath(path);
    } catch (e) {
      setError(describeError(e));
    }
  }

  /** Keep the machine-specific part of an install path out of the settings UI. */
  function shortFolder(path: string): string {
    const sep = path.includes("\\") ? "\\" : "/";
    const parts = path.split(/[\\/]/).filter(Boolean);
    return parts.length <= 2 ? path : `…${sep}${parts.slice(-2).join(sep)}`;
  }

  async function doExport() {
    setError(null);
    try {
      const target = await save({
        title: t("exportData"),
        defaultPath: "vidaro-backup.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof target === "string" && target) {
        await exportData(target);
        flash(t("exportSuccess"));
      }
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function doImport() {
    setError(null);
    try {
      const source = await open({
        title: t("importData"),
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof source === "string" && source) {
        await importData(source);
        flash(t("importSuccess"));
      }
    } catch (e) {
      setError(t("importError", { error: describeError(e) }));
    }
  }

  const installPercent =
    progress && progress.total > 0
      ? Math.floor((progress.received / progress.total) * 100)
      : 0;

  return (
    <div className="view settings-view">
      <div className="settings-tabs" role="tablist">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={group === g.id}
            className={`settings-tab ${group === g.id ? "active" : ""}`}
            onClick={() => setGroup(g.id)}
          >
            {t(g.label)}
          </button>
        ))}
      </div>

      {error && (
        <div className="error-box">
          <b>{t("error")}</b>
          <code>{error}</code>
        </div>
      )}

      {group === "general" && (
      <section className="settings-section">
        <h3>{t("settingsGeneral")}</h3>

        <div className="settings-row">
          <span>{t("theme")}</span>
          <div className="seg">
            <button
              className={`seg-btn ${settings.theme === "light" ? "active" : ""}`}
              onClick={() => updateSettings({ theme: "light" })}
            >
              ☼ {t("light")}
            </button>
            <button
              className={`seg-btn ${settings.theme === "dark" ? "active" : ""}`}
              onClick={() => updateSettings({ theme: "dark" })}
            >
              ◐ {t("dark")}
            </button>
            <button
              className={`seg-btn ${settings.theme === "system" ? "active" : ""}`}
              onClick={() => updateSettings({ theme: "system" })}
            >
              ◉ {t("themeSystem")}
            </button>
          </div>
        </div>

        <div className="settings-row">
          <span>{t("defaultFolder")}</span>
          <div className="dir-row">
            <input className="dir-input" value={settings.defaultDir} readOnly dir="ltr" />
            <button className="btn secondary" onClick={() => void chooseFolder()}>
              {t("chooseFolder")}
            </button>
          </div>
        </div>

        <div className="settings-row">
          <span>{t("maxConcurrent")}</span>
          <input
            type="number"
            min={1}
            max={8}
            value={settings.maxConcurrent}
            onChange={(event) =>
              updateSettings({
                maxConcurrent: Math.min(8, Math.max(1, Number(event.target.value) || 1)),
              })
            }
            style={{ width: 90 }}
          />
        </div>

        <div className="settings-row">
          <span>{t("rateLimit")}</span>
          <input
            type="text"
            value={settings.rateLimit}
            onChange={(event) => updateSettings({ rateLimit: event.target.value })}
            placeholder="5M"
            dir="ltr"
            style={{ width: 140 }}
          />
        </div>
      </section>
      )}

{group === "general" && (
      <section className="settings-section">
        <h3>{t("behavior")}</h3>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.closeToTray}
            onChange={(event) => updateSettings({ closeToTray: event.target.checked })}
          />
          <span>{t("closeToTray")}</span>
        </label>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.clipboardWatch}
            onChange={(event) => updateSettings({ clipboardWatch: event.target.checked })}
          />
          <span>{t("clipboardWatch")}</span>
        </label>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.notifyOnClipboard}
            onChange={(event) => updateSettings({ notifyOnClipboard: event.target.checked })}
            disabled={!settings.clipboardWatch}
          />
          <span>{t("notifyOnClipboard")}</span>
        </label>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.autostartEnabled}
            onChange={(event) => updateSettings({ autostartEnabled: event.target.checked })}
          />
          <span>{t("autostartEnabled")}</span>
        </label>
        <div className="muted small" style={{ marginInlineStart: 24 }}>
          {t("autostartHint")}
        </div>
      </section>
      )}

{group === "tools" && (
      <section className="settings-section">
        <h3>{t("tools")}</h3>

        <div className="settings-row">
          <span>yt-dlp</span>
          <span className="muted">
            {tools?.ytdlpFound
              ? `${t("version")} ${tools.ytdlpVersion ?? "?"}`
              : t("missing")}
          </span>
          <button
            className="btn secondary"
            onClick={() => void updateTools()}
            disabled={busy !== null || !tools?.ytdlpFound}
          >
            {busy === "update" ? t("updating") : t("updateYtdlp")}
          </button>
        </div>

        <div className="settings-row">
          <span>{t("jsRuntime")}</span>
          <span className="muted" dir="ltr" style={{ fontSize: 12 }}>
            {tools?.jsRuntime ?? t("jsRuntimeMissing")}
          </span>
        </div>

        <div className="settings-row">
          <span>ffmpeg</span>
          <span className="muted">{tools?.ffmpegFound ? t("installed") : t("missing")}</span>
          {!tools?.ready && (
            <button
              className="btn secondary"
              onClick={() => void installTools()}
              disabled={busy !== null}
            >
              {busy === "install" ? t("installing", { tool: "…" }) : t("installTools")}
            </button>
          )}
          <button className="ghost-btn" onClick={() => void openToolsFolder()}>
            {t("openToolsFolder")}
          </button>
        </div>

        {busy === "install" && progress && (
          <div className="muted small">
            {t("installing", { tool: progress.tool })}
            {progress.total > 0 ? ` — ${installPercent}%` : ""}
          </div>
        )}
      </section>
      )}

{group === "tools" && (
      <section className="settings-section">
        <h3>{t("format")}</h3>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.writeSubs}
            onChange={(event) => updateSettings({ writeSubs: event.target.checked })}
          />
          <span>{t("subs")}</span>
        </label>

        <div className="settings-row">
          <span>{t("subLangs")}</span>
          <input
            type="text"
            value={settings.subLangs}
            onChange={(event) => updateSettings({ subLangs: event.target.value })}
            dir="ltr"
            style={{ width: 140 }}
          />
        </div>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.embedMetadata}
            onChange={(event) => updateSettings({ embedMetadata: event.target.checked })}
          />
          <span>{t("embedMetadata")}</span>
        </label>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.embedThumbnail}
            onChange={(event) => updateSettings({ embedThumbnail: event.target.checked })}
          />
          <span>{t("embedThumbnail")}</span>
        </label>
      </section>
      )}

{group === "network" && (
      <section className="settings-section">
        <h3>{t("proxy")}</h3>

        <div className="settings-row">
          <span>{t("proxyMode")}</span>
          <div className="seg" style={{ flex: 1, minWidth: 0 }}>
            {(["off", "system", "manual"] as const).map((mode) => (
              <button
                key={mode}
                className={`seg-btn ${settings.proxyMode === mode ? "active" : ""}`}
                onClick={() => updateSettings({ proxyMode: mode })}
              >
                {mode === "off"
                  ? t("proxyOff")
                  : mode === "system"
                    ? t("proxySystem")
                    : t("proxyManual")}
              </button>
            ))}
          </div>
        </div>

        {settings.proxyMode === "manual" && (
          <div className="settings-row" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ minWidth: 60 }}>{t("proxyHost")}</label>
            <input
              type="text"
              value={settings.proxyHost}
              onChange={(event) => updateSettings({ proxyHost: event.target.value })}
              placeholder="127.0.0.1"
              dir="ltr"
              style={{ flex: 1, minWidth: 120 }}
            />
            <label style={{ minWidth: 50 }}>{t("proxyPort")}</label>
            <input
              type="text"
              inputMode="numeric"
              value={settings.proxyPort}
              onChange={(event) =>
                updateSettings({ proxyPort: event.target.value.replace(/\D/g, "") })
              }
              placeholder="8080"
              dir="ltr"
              style={{ width: 80 }}
            />
          </div>
        )}

        <div className="muted small" style={{ marginTop: 8, marginInlineStart: 24 }}>
          {t("proxyNote")}
        </div>
      </section>
      )}

{group === "youtube" && (
      <section className="settings-section">
        <h3>{t("account")}</h3>

        <div className="settings-row">
          <span>{t("cookiesMode")}</span>
          <div className="seg">
            {(["off", "browser", "file"] as const).map((mode) => (
              <button
                key={mode}
                className={`seg-btn ${settings.cookiesMode === mode ? "active" : ""}`}
                onClick={() => updateSettings({ cookiesMode: mode })}
              >
                {mode === "off"
                  ? t("cookiesOff")
                  : mode === "browser"
                    ? t("cookiesBrowser")
                    : t("cookiesFile")}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <span>{t("cookiesBrowserPick")}</span>
          <select
            value={settings.cookiesBrowser}
            onChange={(event) =>
              updateSettings({ cookiesBrowser: event.target.value })
            }
          >
            {["chrome", "chromium", "edge", "brave", "vivaldi", "opera", "firefox", "safari"].map(
              (browser) => (
                <option key={browser} value={browser}>
                  {browser}
                </option>
              ),
            )}
          </select>
        </div>

        {settings.cookiesMode === "file" && (
          <div className="settings-row">
            <span>{t("cookiesFilePick")}</span>
            <div className="dir-row">
              <input
                className="dir-input"
                value={settings.cookiesFile}
                readOnly
                dir="ltr"
              />
              <button className="btn secondary" onClick={() => void chooseCookies()}>
                {t("chooseCookies")}
              </button>
            </div>
          </div>
        )}

        <div className="muted small" style={{ marginInlineStart: 24 }}>
          {t("cookiesHint")}
        </div>
        {settings.cookiesMode === "browser" && (
          <div className="muted small" style={{ marginInlineStart: 24 }}>
            {t("cookiesBrowserHint")}
          </div>
        )}

        {APP_BOUND_BROWSERS.includes(settings.cookiesBrowser) && (
          <div className="muted small" style={{ marginInlineStart: 24, color: "var(--warn, #b45309)" }}>
            {t("appBoundWarn")}
          </div>
        )}

        <div className="settings-row">
          <span>{t("signInBrowser")}</span>
          <button
            className="btn secondary"
            onClick={() => void openBrowserLogin(settings.cookiesBrowser)}
          >
            {settings.cookiesBrowser}
          </button>
        </div>

        <div className="settings-row">
          <span>{t("savedSession")}</span>
          <span className="muted small">
            {session?.hasFile
              ? t("sessionReady", { n: session.authCookies })
              : t("sessionMissing")}
          </span>
          <button
            className="btn secondary"
            onClick={() => void importSession()}
            disabled={busy !== null}
          >
            {busy === "session" ? t("importingSession") : t("importSession")}
          </button>
        </div>
        <div className="muted small" style={{ marginInlineStart: 24 }}>
          {t("sessionHint")}
        </div>

        <div className="settings-row">
          <span>{t("pasteCookies")}</span>
          <button
            className="ghost-btn"
            onClick={() => setPasteOpen((open) => !open)}
          >
            {pasteOpen ? t("cancel") : t("pasteCookies")}
          </button>
        </div>
        {pasteOpen && (
          <>
            <div className="muted small" style={{ marginInlineStart: 24 }}>
              {t("pasteCookiesHint")}
            </div>
            <textarea
              className="cookies-paste"
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              spellCheck={false}
              dir="ltr"
              rows={6}
            />
            <div style={{ marginInlineStart: 24 }}>
              <button
                className="btn secondary"
                onClick={() => void savePastedCookies()}
                disabled={busy !== null || !pasteText.trim()}
              >
                {t("savePaste")}
              </button>
            </div>
          </>
        )}
      </section>
      )}

{group === "downloads" && (
      <section className="settings-section">
        <h3>{t("reliability")}</h3>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.autoRetry}
            onChange={(event) => updateSettings({ autoRetry: event.target.checked })}
          />
          <span>{t("autoRetry")}</span>
        </label>

        <div className="settings-row">
          <span>{t("autoRetryMax")}</span>
          <input
            type="number"
            min={0}
            max={20}
            value={settings.autoRetryMax}
            disabled={!settings.autoRetry}
            onChange={(event) =>
              updateSettings({
                autoRetryMax: Math.min(20, Math.max(0, Number(event.target.value) || 0)),
              })
            }
            style={{ width: 90 }}
          />
        </div>

        <div className="settings-row">
          <span>{t("retryDelay")}</span>
          <input
            type="number"
            min={30}
            max={86400}
            step={30}
            value={settings.retryDelaySecs}
            disabled={!settings.autoRetry}
            onChange={(event) =>
              updateSettings({
                retryDelaySecs: Math.min(
                  86400,
                  Math.max(30, Number(event.target.value) || 30),
                ),
              })
            }
            style={{ width: 110 }}
          />
        </div>

        <div className="muted small" style={{ marginInlineStart: 24 }}>
          {t("retryHint")}
        </div>

        <div className="settings-row">
          <span>{t("testConnection")}</span>
          <button
            className="btn secondary"
            onClick={() => void runConnectionTest()}
            disabled={busy !== null}
          >
            {busy === "test" ? t("testingConnection") : t("testConnection")}
          </button>
        </div>

        {report && (
          <div
            className="muted small"
            style={{
              marginInlineStart: 24,
              color: report.ok ? "var(--ok)" : "var(--warn)",
            }}
          >
            {report.ok ? `${t("testOk")} — ` : ""}
            {report.message}
          </div>
        )}
      </section>
      )}

{group === "downloads" && (
      <section className="settings-section">
        <h3>{t("scheduler")}</h3>

        <label className="settings-row check">
          <input
            type="checkbox"
            checked={settings.schedulerEnabled}
            onChange={(event) => updateSettings({ schedulerEnabled: event.target.checked })}
          />
          <span>{t("schedulerEnabled")}</span>
        </label>

        <div className="settings-row">
          <span>{t("schedulerStart")}</span>
          <input
            type="time"
            value={settings.schedulerStart}
            onChange={(event) => updateSettings({ schedulerStart: event.target.value })}
            disabled={!settings.schedulerEnabled}
            style={{ width: 140 }}
          />
        </div>

        <div className="settings-row">
          <span>{t("schedulerEnd")}</span>
          <input
            type="time"
            value={settings.schedulerEnd}
            onChange={(event) => updateSettings({ schedulerEnd: event.target.value })}
            disabled={!settings.schedulerEnabled}
            style={{ width: 140 }}
          />
        </div>

        <div className="muted small" style={{ marginTop: 8, marginInlineStart: 24 }}>
          {t("schedulerNote")}
        </div>
      </section>
      )}

{group === "extension" && (
      <section className="settings-section">
        <h3>{t("settingsExtension")}</h3>

        <div className="settings-row">
          <span>{t("extRegistered")}</span>
          <span className="muted">{ext ? String(ext.registeredBrowsers) : "…"}</span>
        </div>

        <div className="settings-row">
          <span>{t("extBridge")}</span>
          <span className="muted">
            {ext?.bridgePort
              ? t("extBridgeOn", { port: ext.bridgePort })
              : ext
                ? t("extBridgeOff")
                : "…"}
          </span>
        </div>

        <div className="settings-row">
          <span>{t("extSelfTest")}</span>
          {selfTest && (
            <span className={selfTest.ok ? "" : "error-text"}>
              {selfTest.ok
                ? t("extSelfTestOk")
                : t("extSelfTestFail", { detail: selfTest.detail })}
            </span>
          )}
          <button
            className="btn secondary"
            onClick={() => void runSelfTest()}
            disabled={busy !== null}
          >
            {busy === "selftest" ? t("extSelfTesting") : t("extSelfTest")}
          </button>
        </div>

        <div className="settings-row">
          <span>{t("extManifest")}</span>
          <input className="dir-input" value={ext?.manifestPath ?? ""} readOnly dir="ltr" />
          <button
            className="btn secondary"
            onClick={() => ext && void copyExtension(ext.manifestPath)}
            disabled={!ext}
          >
            {t("copyPath")}
          </button>
        </div>

        <h3 style={{ marginTop: 24 }}>{t("extIdsTitle")}</h3>
        <div className="settings-row">
          <span>{t("extChromeId")}</span>
          <code className="muted">{ext?.chromeId ?? ""}</code>
          <button
            className="btn secondary"
            onClick={() => ext && void copyExtension(ext.chromeId)}
            disabled={!ext}
          >
            {t("copy")}
          </button>
        </div>
        <div className="settings-row">
          <span>{t("extFirefoxId")}</span>
          <code className="muted">{ext?.firefoxId ?? ""}</code>
          <button
            className="btn secondary"
            onClick={() => ext && void copyExtension(ext.firefoxId)}
            disabled={!ext}
          >
            {t("copy")}
          </button>
        </div>

        <h3 style={{ marginTop: 24 }}>{t("extInstallTitle")}</h3>
        <pre className="ext-steps">{t("extInstallChromium")}</pre>
        {ext?.chromeFolder ? (
          <div className="settings-row">
            <span>{t("extFolder")}</span>
            <span className="folder-hint" dir="ltr" title={ext.chromeFolder}>
              {shortFolder(ext.chromeFolder)}
            </span>
            <button
              className="btn secondary"
              onClick={() => void showExtensionFolder(ext.chromeFolder!)}
            >
              {t("openFolder")}
            </button>
            <button
              className="btn secondary"
              onClick={() => void copyExtension(ext.chromeFolder!)}
            >
              {t("extCopyFolder")}
            </button>
          </div>
        ) : (
          <p className="muted small" style={{ marginTop: 8 }}>
            {t("extFolderMissing")}
          </p>
        )}

        <h3 style={{ marginTop: 24 }}>{t("extInstallTitleFf")}</h3>
        <pre className="ext-steps">{t("extInstallFirefox")}</pre>
        {ext?.firefoxFolder ? (
          <div className="settings-row">
            <span>{t("extFolder")}</span>
            <span className="folder-hint" dir="ltr" title={ext.firefoxFolder}>
              {shortFolder(ext.firefoxFolder)}
            </span>
            <button
              className="btn secondary"
              onClick={() => void showExtensionFolder(ext.firefoxFolder!)}
            >
              {t("openFolder")}
            </button>
            <button
              className="btn secondary"
              onClick={() => void copyExtension(ext.firefoxFolder!)}
            >
              {t("extCopyFolder")}
            </button>
          </div>
        ) : (
          <p className="muted small" style={{ marginTop: 8 }}>
            {t("extFolderMissing")}
          </p>
        )}
      </section>
      )}

{group === "data" && (
      <section className="settings-section">
        <h3>{t("importExport")}</h3>
        <div className="settings-row">
          <button className="btn secondary" onClick={() => void doExport()}>
            {t("exportData")}
          </button>
          <button className="btn secondary" onClick={() => void doImport()}>
            {t("importData")}
          </button>
        </div>
      </section>
      )}

      {toast && <div className="saved-toast">{toast}</div>}
    </div>
  );
}
