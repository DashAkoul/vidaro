import { useI18n } from "../../lib/i18n";
import { shortFolder } from "../../lib/path-utils";
import type { ExtensionSelfTest, ExtensionStatus } from "../../lib/types";

interface ExtensionSectionProps {
  ext: ExtensionStatus | null;
  selfTest: ExtensionSelfTest | null;
  busy: string | null;
  onSelfTest: () => void;
  onCopy: (value: string) => void;
  onReveal: (path: string) => void;
}

export function ExtensionSection({
  ext,
  selfTest,
  busy,
  onSelfTest,
  onCopy,
  onReveal,
}: ExtensionSectionProps) {
  const { t } = useI18n();

  return (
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
        <button className="btn secondary" onClick={onSelfTest} disabled={busy !== null}>
          {busy === "selftest" ? t("extSelfTesting") : t("extSelfTest")}
        </button>
      </div>

      <div className="settings-row">
        <span>{t("extManifest")}</span>
        <input className="dir-input" value={ext?.manifestPath ?? ""} readOnly dir="ltr" />
        <button className="btn secondary" onClick={() => ext && onCopy(ext.manifestPath)} disabled={!ext}>
          {t("copyPath")}
        </button>
      </div>

      <h3 style={{ marginTop: 24 }}>{t("extIdsTitle")}</h3>
      <div className="settings-row">
        <span>{t("extChromeId")}</span>
        <code className="muted">{ext?.chromeId ?? ""}</code>
        <button className="btn secondary" onClick={() => ext && onCopy(ext.chromeId)} disabled={!ext}>
          {t("copy")}
        </button>
      </div>
      <div className="settings-row">
        <span>{t("extFirefoxId")}</span>
        <code className="muted">{ext?.firefoxId ?? ""}</code>
        <button className="btn secondary" onClick={() => ext && onCopy(ext.firefoxId)} disabled={!ext}>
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
          <button className="btn secondary" onClick={() => onReveal(ext.chromeFolder!)}>
            {t("openFolder")}
          </button>
          <button className="btn secondary" onClick={() => onCopy(ext.chromeFolder!)}>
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
          <button className="btn secondary" onClick={() => onReveal(ext.firefoxFolder!)}>
            {t("openFolder")}
          </button>
          <button className="btn secondary" onClick={() => onCopy(ext.firefoxFolder!)}>
            {t("extCopyFolder")}
          </button>
        </div>
      ) : (
        <p className="muted small" style={{ marginTop: 8 }}>
          {t("extFolderMissing")}
        </p>
      )}
    </section>
  );
}
