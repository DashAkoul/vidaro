import { useI18n } from "../../lib/i18n";
import type { ToolStatus, ToolsProgress } from "../../lib/types";

interface ToolsSectionProps {
  tools: ToolStatus | null;
  busy: string | null;
  progress: ToolsProgress | null;
  installPercent: number;
  onUpdate: () => void;
  onInstall: () => void;
  onOpenFolder: () => void;
}

export function ToolsSection({
  tools,
  busy,
  progress,
  installPercent,
  onUpdate,
  onInstall,
  onOpenFolder,
}: ToolsSectionProps) {
  const { t } = useI18n();

  return (
    <section className="settings-section">
      <h3>{t("tools")}</h3>

      <div className="settings-row">
        <span>yt-dlp</span>
        <span className="muted">
          {tools?.ytdlpFound ? `${t("version")} ${tools.ytdlpVersion ?? "?"}` : t("missing")}
        </span>
        <button
          className="btn secondary"
          onClick={onUpdate}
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
          <button className="btn secondary" onClick={onInstall} disabled={busy !== null}>
            {busy === "install" ? t("installing", { tool: "…" }) : t("installTools")}
          </button>
        )}
        <button className="ghost-btn" onClick={onOpenFolder}>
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
  );
}
