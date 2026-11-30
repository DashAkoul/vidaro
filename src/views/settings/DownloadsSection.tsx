import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";
import type { ConnectionReport } from "../../lib/types";

interface DownloadsSectionProps {
  busy: string | null;
  report: ConnectionReport | null;
  onTest: () => void;
}

export function DownloadsSection({ busy, report, onTest }: DownloadsSectionProps) {
  const { t } = useI18n();
  const { settings, updateSettings } = useApp();

  return (
    <>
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
                retryDelaySecs: Math.min(86400, Math.max(30, Number(event.target.value) || 30)),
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
          <button className="btn secondary" onClick={onTest} disabled={busy !== null}>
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
    </>
  );
}
