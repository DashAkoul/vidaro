import { openBrowserLogin } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";
import type { SessionStatus } from "../../lib/types";
import { APP_BOUND_BROWSERS } from "./types";

interface AccountSectionProps {
  session: SessionStatus | null;
  busy: string | null;
  pasteOpen: boolean;
  pasteText: string;
  onChooseCookies: () => void;
  onImportSession: () => void;
  onTogglePaste: () => void;
  onPasteText: (value: string) => void;
  onSavePaste: () => void;
}

export function AccountSection({
  session,
  busy,
  pasteOpen,
  pasteText,
  onChooseCookies,
  onImportSession,
  onTogglePaste,
  onPasteText,
  onSavePaste,
}: AccountSectionProps) {
  const { t } = useI18n();
  const { settings, updateSettings } = useApp();

  return (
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
              {mode === "off" ? t("cookiesOff") : mode === "browser" ? t("cookiesBrowser") : t("cookiesFile")}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <span>{t("cookiesBrowserPick")}</span>
        <select
          value={settings.cookiesBrowser}
          onChange={(event) => updateSettings({ cookiesBrowser: event.target.value })}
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
            <input className="dir-input" value={settings.cookiesFile} readOnly dir="ltr" />
            <button className="btn secondary" onClick={onChooseCookies}>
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
        <button className="btn secondary" onClick={() => void openBrowserLogin(settings.cookiesBrowser)}>
          {settings.cookiesBrowser}
        </button>
      </div>

      <div className="settings-row">
        <span>{t("savedSession")}</span>
        <span className="muted small">
          {session?.hasFile ? t("sessionReady", { n: session.authCookies }) : t("sessionMissing")}
        </span>
        <button className="btn secondary" onClick={onImportSession} disabled={busy !== null}>
          {busy === "session" ? t("importingSession") : t("importSession")}
        </button>
      </div>
      <div className="muted small" style={{ marginInlineStart: 24 }}>
        {t("sessionHint")}
      </div>

      <div className="settings-row">
        <span>{t("pasteCookies")}</span>
        <button className="ghost-btn" onClick={onTogglePaste}>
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
            onChange={(event) => onPasteText(event.target.value)}
            spellCheck={false}
            dir="ltr"
            rows={6}
          />
          <div style={{ marginInlineStart: 24 }}>
            <button
              className="btn secondary"
              onClick={onSavePaste}
              disabled={busy !== null || !pasteText.trim()}
            >
              {t("savePaste")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
