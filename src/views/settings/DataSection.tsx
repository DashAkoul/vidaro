import { useI18n } from "../../lib/i18n";

export function DataSection({
  onExport,
  onImport,
}: {
  onExport: () => void;
  onImport: () => void;
}) {
  const { t } = useI18n();

  return (
    <section className="settings-section">
      <h3>{t("importExport")}</h3>
      <div className="settings-row">
        <button className="btn secondary" onClick={onExport}>
          {t("exportData")}
        </button>
        <button className="btn secondary" onClick={onImport}>
          {t("importData")}
        </button>
      </div>
    </section>
  );
}
