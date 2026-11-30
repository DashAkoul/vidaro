import { useApp } from "../../lib/app-context";
import { useI18n } from "../../lib/i18n";

export function FormatSection() {
  const { t } = useI18n();
  const { settings, updateSettings } = useApp();

  return (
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
  );
}
