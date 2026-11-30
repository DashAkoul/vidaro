import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";

export function GeneralSection({ onChooseFolder }: { onChooseFolder: () => void }) {
  const { t } = useI18n();
  const { settings, updateSettings } = useApp();

  return (
    <>
      <section className="settings-section">
        <h3>{t("settingsGeneral")}</h3>

        <div className="settings-row">
          <span>{t("theme")}</span>
          <div className="seg">
            {(["light", "dark", "system"] as const).map((theme) => (
              <button
                key={theme}
                className={`seg-btn ${settings.theme === theme ? "active" : ""}`}
                onClick={() => updateSettings({ theme })}
              >
                {theme === "light" ? "☼" : theme === "dark" ? "◐" : "◉"}{" "}
                {theme === "light" ? t("light") : theme === "dark" ? t("dark") : t("themeSystem")}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <span>{t("defaultFolder")}</span>
          <div className="dir-row">
            <input className="dir-input" value={settings.defaultDir} readOnly dir="ltr" />
            <button className="btn secondary" onClick={onChooseFolder}>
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
    </>
  );
}
