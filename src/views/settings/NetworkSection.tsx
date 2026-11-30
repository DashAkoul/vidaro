import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";

export function NetworkSection() {
  const { t } = useI18n();
  const { settings, updateSettings } = useApp();

  return (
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
              {mode === "off" ? t("proxyOff") : mode === "system" ? t("proxySystem") : t("proxyManual")}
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
            onChange={(event) => updateSettings({ proxyPort: event.target.value.replace(/\D/g, "") })}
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
  );
}
