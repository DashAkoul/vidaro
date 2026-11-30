import { useEffect, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";

import { useApp } from "../lib/app-context";
import {
  binariesStatus,
  describeError,
  ensureBinaries,
  exportData,
  extensionSelfTest,
  extensionStatus,
  importBrowserCookies,
  importData,
  onToolsProgress,
  openToolsFolder,
  revealPath,
  saveCookiesText,
  sessionStatus,
  testConnection,
  updateYtdlp,
} from "../lib/api";
import { copyText } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import type {
  ConnectionReport,
  ExtensionSelfTest,
  ExtensionStatus,
  SessionStatus,
  ToolsProgress,
} from "../lib/types";
import { AccountSection } from "./settings/AccountSection";
import { DataSection } from "./settings/DataSection";
import { DownloadsSection } from "./settings/DownloadsSection";
import { ExtensionSection } from "./settings/ExtensionSection";
import { FormatSection } from "./settings/FormatSection";
import { GeneralSection } from "./settings/GeneralSection";
import { NetworkSection } from "./settings/NetworkSection";
import { ToolsSection } from "./settings/ToolsSection";
import { UpdateSection } from "./settings/UpdateSection";
import { GROUPS, type SettingsGroup } from "./settings/types";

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

  async function copyValue(value: string) {
    if (await copyText(value)) flash(t("saved"));
  }

  async function reveal(value: string) {
    try {
      await revealPath(value);
    } catch (e) {
      setError(describeError(e));
    }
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
        {GROUPS.map((entry) => (
          <button
            key={entry.id}
            role="tab"
            aria-selected={group === entry.id}
            className={`settings-tab ${group === entry.id ? "active" : ""}`}
            onClick={() => setGroup(entry.id)}
          >
            {t(entry.label)}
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
        <>
          <UpdateSection />
          <GeneralSection onChooseFolder={() => void chooseFolder()} />
        </>
      )}

      {group === "tools" && (
        <>
          <ToolsSection
            tools={tools}
            busy={busy}
            progress={progress}
            installPercent={installPercent}
            onUpdate={() => void updateTools()}
            onInstall={() => void installTools()}
            onOpenFolder={() => void openToolsFolder()}
          />
          <FormatSection />
        </>
      )}

      {group === "network" && <NetworkSection />}

      {group === "youtube" && (
        <AccountSection
          session={session}
          busy={busy}
          pasteOpen={pasteOpen}
          pasteText={pasteText}
          onChooseCookies={() => void chooseCookies()}
          onImportSession={() => void importSession()}
          onTogglePaste={() => setPasteOpen((value) => !value)}
          onPasteText={setPasteText}
          onSavePaste={() => void savePastedCookies()}
        />
      )}

      {group === "downloads" && (
        <DownloadsSection
          busy={busy}
          report={report}
          onTest={() => void runConnectionTest()}
        />
      )}

      {group === "extension" && (
        <ExtensionSection
          ext={ext}
          selfTest={selfTest}
          busy={busy}
          onSelfTest={() => void runSelfTest()}
          onCopy={(value) => void copyValue(value)}
          onReveal={(value) => void reveal(value)}
        />
      )}

      {group === "data" && (
        <DataSection onExport={() => void doExport()} onImport={() => void doImport()} />
      )}

      {toast && <div className="saved-toast">{toast}</div>}
    </div>
  );
}
