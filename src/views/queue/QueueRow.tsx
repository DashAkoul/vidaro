import { memo, useState, type MouseEvent as ReactMouseEvent } from "react";

import {
  cancelItem,
  openDownloadFolder,
  pauseItem,
  removeItem,
  resumeItem,
  retryItem,
  updateItemSchedule,
} from "../../lib/api";
import { clampPercent, formatBytes, formatEta, formatSpeed } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Item } from "../../lib/types";
import { STAGE_LABEL, STATUS_LABEL } from "./model";

interface QueueRowProps {
  item: Item;
  onAction: (action: () => Promise<unknown>) => Promise<void>;
  onMenu: (event: ReactMouseEvent, item: Item) => void;
}

export const QueueRow = memo(function QueueRow({
  item,
  onAction,
  onMenu,
}: QueueRowProps) {
  const { t } = useI18n();
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [start, setStart] = useState(item.scheduleStart ?? "");
  const [end, setEnd] = useState(item.scheduleEnd ?? "");

  const percent = clampPercent(item.percent);
  const running = item.status === "active";
  const canSchedule =
    item.status === "queued" || item.status === "scheduled" || item.status === "paused";

  return (
    <div className={`dl-card ${item.status}`} onContextMenu={(event) => onMenu(event, item)}>
      <div className="dl-card-main">
        <div className="dl-title" title={item.title}>
          {item.index != null && (
            <span className="row-index">{String(item.index).padStart(3, "0")}</span>
          )}
          <span className="dl-title-text">{item.title}</span>
          <span className="dl-percent">
            {item.status === "completed" ? "100%" : `${Math.floor(percent)}%`}
          </span>
        </div>

        <div className="dl-sub">
          <span className={`status-chip ${item.status}`}>
            {item.retryAt ? t("statusRetrying") : t(STATUS_LABEL[item.status])}
            {running ? ` · ${t(STAGE_LABEL[item.stage] ?? "stageDownload")}` : ""}
          </span>
          {item.audioOnly && <span className="badge-chip">MP3</span>}
          {!item.audioOnly && item.quality !== "best" && (
            <span className="badge-chip">{item.quality}p</span>
          )}
          {item.totalBytes > 0 && (
            <span className="muted small">
              {formatBytes(item.downloadedBytes)} / {formatBytes(item.totalBytes)}
            </span>
          )}
          {running && item.speedBps > 0 && (
            <span className="dl-speed">{formatSpeed(item.speedBps)}</span>
          )}
          {running && item.etaSecs > 0 && (
            <span className="dl-eta">{t("eta", { v: formatEta(item.etaSecs) })}</span>
          )}
          {(item.status === "error" || item.retryAt) && item.error && (
            <span
              className={`error-inline ${item.retryAt ? "retry-note" : ""}`}
              title={item.error}
            >
              {item.error}
            </span>
          )}
        </div>

        <div className="progress-track card">
          <div
            className={`progress-fill ${item.status}`}
            style={{ width: `${item.status === "completed" ? 100 : percent}%` }}
          />
        </div>
      </div>

      <div className="dl-actions">
        {(item.status === "active" || item.status === "queued") && (
          <button
            className="icon-btn"
            title={t("pause")}
            onClick={() => void onAction(() => pauseItem(item.id))}
          >
            ❚❚
          </button>
        )}
        {item.status === "paused" && (
          <button
            className="icon-btn"
            title={t("resume")}
            onClick={() => void onAction(() => resumeItem(item.id))}
          >
            ▶
          </button>
        )}
        {(item.status === "active" ||
          item.status === "queued" ||
          item.status === "paused" ||
          item.status === "scheduled") && (
          <button
            className="icon-btn danger"
            title={t("cancel")}
            onClick={() => void onAction(() => cancelItem(item.id))}
          >
            ✕
          </button>
        )}
        {item.status === "error" && (
          <button
            className="icon-btn"
            title={t("retry")}
            onClick={() => void onAction(() => retryItem(item.id))}
          >
            ↻
          </button>
        )}
        {(item.status === "completed" || item.status === "cancelled") && (
          <button
            className="icon-btn"
            title={t("openFolder")}
            onClick={() => void onAction(() => openDownloadFolder(item.id))}
          >
            📂
          </button>
        )}
        {canSchedule && !editingSchedule && (
          <button
            className="icon-btn"
            title={t("perItemSchedule")}
            onClick={() => setEditingSchedule(true)}
          >
            🕐
          </button>
        )}
        {canSchedule && editingSchedule && (
          <div className="schedule-inline">
            <input
              type="time"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              style={{ width: 100 }}
            />
            <input
              type="time"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              style={{ width: 100 }}
            />
            <button
              className="icon-btn"
              title={t("save")}
              onClick={() =>
                void onAction(async () => {
                  await updateItemSchedule(item.id, start || null, end || null);
                  setEditingSchedule(false);
                })
              }
            >
              ✓
            </button>
            <button
              className="icon-btn"
              title={t("clearSchedule")}
              onClick={() =>
                void onAction(async () => {
                  await updateItemSchedule(item.id, null, null);
                  setStart("");
                  setEnd("");
                  setEditingSchedule(false);
                })
              }
            >
              ✕
            </button>
            <button
              className="icon-btn"
              title={t("dismiss")}
              onClick={() => setEditingSchedule(false)}
            >
              ×
            </button>
          </div>
        )}
        <button
          className="icon-btn"
          title={t("remove")}
          onClick={() => void onAction(() => removeItem(item.id))}
        >
          🗑
        </button>
      </div>
    </div>
  );
});
