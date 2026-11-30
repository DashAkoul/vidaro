import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";
import { useUpdater } from "../../lib/updater-context";

/** Update status card shown at the top of Settings → General. */
export function UpdateSection() {
  const { t } = useI18n();
  const { info } = useApp();
  const {
    phase,
    currentVersion,
    availableVersion,
    notes,
    publishedAt,
    progress,
    error,
    supported,
    checkNow,
    install,
    restart,
  } = useUpdater();

  const version = currentVersion ?? info?.version ?? "—";
  const checking = phase === "checking";
  const busy = phase === "downloading";

  return (
    <section className="settings-section update-section">
      <div className="update-heading">
        <div>
          <h3>{t("updateTitle")}</h3>
          <p className="muted small">
            {t("updateCurrent")}: <strong>Vidaro {version}</strong>
          </p>
        </div>
        <button
          className="btn secondary"
          onClick={() => void checkNow()}
          disabled={!supported || checking || busy}
        >
          {checking ? t("updateChecking") : t("updateCheck")}
        </button>
      </div>

      {!supported && (
        <p className="muted small update-note">{t("updateDesktopOnly")}</p>
      )}

      {supported && phase === "idle" && (
        <p className="muted small update-note">{t("updateUpToDate")}</p>
      )}

      {supported && phase === "available" && availableVersion && (
        <div className="update-card">
          <div className="update-card-title">
            <span className="update-badge">↑</span>
            <strong>{t("updateAvailable", { version: availableVersion })}</strong>
          </div>
          {publishedAt && <p className="muted small">{publishedAt.slice(0, 10)}</p>}
          {notes && <p className="update-notes">{notes}</p>}
          <button className="btn primary" onClick={() => void install()}>
            {t("updateInstall")}
          </button>
        </div>
      )}

      {supported && phase === "downloading" && (
        <div className="update-card">
          <div className="update-card-title">
            <span className="update-badge">↓</span>
            <strong>{t("updateDownloading", { percent: progress })}</strong>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {supported && phase === "ready" && (
        <div className="update-card">
          <strong>{t("updateReady")}</strong>
          <button className="btn primary" onClick={() => void restart()}>
            {t("updateRestart")}
          </button>
        </div>
      )}

      {supported && phase === "error" && (
        <p className="form-error" role="alert">
          {t("updateError", { detail: error ?? "" })}
        </p>
      )}

      {supported && (
        <p className="muted small update-note">{t("updateAutomatic")}</p>
      )}
    </section>
  );
}
