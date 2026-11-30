import { memo, useCallback, useMemo, useState } from "react";

import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu";
import { useApp, type QueueFilter } from "../lib/app-context";
import {
  cancelItem,
  clearAll,
  clearFinished,
  describeError,
  openDownloadFolder,
  openFile,
  pauseAll,
  pauseItem,
  removeItem,
  resumeAll,
  resumeItem,
  retryFailed,
  retryItem,
  updateItemSchedule,
} from "../lib/api";
import { copyText } from "../lib/clipboard";
import { clampPercent, formatBytes, formatEta, formatSpeed } from "../lib/format";
import { useI18n, type TKey } from "../lib/i18n";
import type { Item, ItemStatus } from "../lib/types";

const STATUS_LABEL: Record<ItemStatus, TKey> = {
  queued: "statusQueued",
  active: "statusActive",
  paused: "statusPaused",
  completed: "statusCompleted",
  error: "statusError",
  cancelled: "statusCancelled",
  scheduled: "statusScheduled",
};

const STAGE_LABEL: Record<string, TKey> = {
  download: "stageDownload",
  merge: "stageMerge",
  audio: "stageAudio",
  done: "stageDone",
};

const FILTERS: Record<QueueFilter, (item: Item) => boolean> = {
  all: () => true,
  downloading: (item) =>
    item.status === "active" || item.status === "queued" || item.status === "scheduled",
  completed: (item) => item.status === "completed",
  paused: (item) => item.status === "paused",
  failed: (item) => item.status === "error",
};

type Translate = (key: TKey, vars?: Record<string, string | number>) => string;
type Guard = (action: () => Promise<unknown>) => Promise<void>;
type Copy = (text: string) => Promise<void>;

/**
 * Build the right-click menu for one row.
 *
 * Items are contextual: a running download offers pause/cancel, a finished one
 * offers open/copy path, and a cancelled one offers a fresh attempt. Actions
 * always go through the same `guard` used by the inline buttons, so failures
 * are reported consistently.
 */
function buildMenu(item: Item, t: Translate, guard: Guard, copy: Copy): ContextMenuItem[] {
  const running =
    item.status === "active" || item.status === "queued" || item.status === "scheduled";
  const paused = item.status === "paused";
  const items: ContextMenuItem[] = [];

  if (running) {
    items.push({
      id: "pause",
      label: t("pause"),
      icon: "❚❚",
      onSelect: () => void guard(() => pauseItem(item.id)),
    });
  }
  if (paused) {
    items.push({
      id: "resume",
      label: t("resume"),
      icon: "▶",
      onSelect: () => void guard(() => resumeItem(item.id)),
    });
  }
  if (item.status === "error" || item.status === "cancelled") {
    items.push({
      id: "retry",
      label: item.status === "cancelled" ? t("downloadAgain") : t("retry"),
      icon: "↻",
      onSelect: () => void guard(() => retryItem(item.id)),
    });
  }
  if (running || paused) {
    items.push({
      id: "cancel",
      label: t("cancel"),
      icon: "✕",
      danger: true,
      onSelect: () => void guard(() => cancelItem(item.id)),
    });
  }

  items.push({
    id: "copyLink",
    label: t("copyLink"),
    icon: "🔗",
    separator: true,
    onSelect: () => void copy(item.url),
  });
  items.push({
    id: "copyTitle",
    label: t("copyTitle"),
    icon: "📝",
    onSelect: () => void copy(item.title),
  });
  if (item.outputPath) {
    items.push({
      id: "copyPath",
      label: t("copyPath"),
      icon: "📄",
      onSelect: () => void copy(item.outputPath as string),
    });
  }

  if (item.status === "completed" && item.outputPath) {
    items.push({
      id: "openFile",
      label: t("openFile"),
      icon: "▶️",
      separator: true,
      onSelect: () => void guard(() => openFile(item.outputPath as string)),
    });
    items.push({
      id: "openFolder",
      label: t("openFolder"),
      icon: "📂",
      onSelect: () => void guard(() => openDownloadFolder(item.id)),
    });
  } else {
    items.push({
      id: "openFolder",
      label: t("openFolder"),
      icon: "📂",
      separator: true,
      onSelect: () => void guard(() => openDownloadFolder(item.id)),
    });
  }

  items.push({
    id: "remove",
    label: t("remove"),
    icon: "🗑",
    danger: true,
    separator: true,
    onSelect: () => void guard(() => removeItem(item.id)),
  });

  return items;
}

interface Group {
  key: string;
  title: string | null;
  items: Item[];
  completed: number;
  averagePercent: number;
  hasActive: boolean;
}

/**
 * The group header's right-click menu. It mirrors the per-row actions but
 * applies them to every item in the batch, so a 100-video playlist can be
 * paused or discarded in one gesture.
 */
function buildGroupMenu(
  group: Group,
  t: Translate,
  run: (targets: Item[], action: (id: string) => Promise<unknown>) => void,
): ContextMenuItem[] {
  const running = group.items.filter(
    (item) =>
      item.status === "active" || item.status === "queued" || item.status === "scheduled",
  );
  const paused = group.items.filter((item) => item.status === "paused");
  const failed = group.items.filter((item) => item.status === "error");
  const items: ContextMenuItem[] = [];

  if (running.length > 0) {
    items.push({
      id: "pauseGroup",
      label: `${t("pause")} (${running.length})`,
      icon: "❚❚",
      onSelect: () => run(running, pauseItem),
    });
  }
  if (paused.length > 0) {
    items.push({
      id: "resumeGroup",
      label: `${t("resume")} (${paused.length})`,
      icon: "▶",
      onSelect: () => run(paused, resumeItem),
    });
  }
  if (failed.length > 0) {
    items.push({
      id: "retryGroup",
      label: `${t("retryFailed")} (${failed.length})`,
      icon: "↻",
      onSelect: () => run(failed, retryItem),
    });
  }

  items.push({
    id: "removeGroup",
    label: `${t("removeAll")} (${group.items.length})`,
    icon: "🗑",
    danger: true,
    separator: true,
    onSelect: () => run(group.items, removeItem),
  });

  return items;
}

export default function Queue() {
  const { t } = useI18n();
  const { items, queueFilter } = useApp();
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const groups = useMemo<Group[]>(() => {
    const query = search.trim().toLowerCase();
    const visible = items
      .filter(FILTERS[queueFilter])
      .filter((item) =>
        query
          ? item.title.toLowerCase().includes(query) ||
            item.batchName.toLowerCase().includes(query)
          : true,
      );

    const map = new Map<string, Group>();
    for (const item of visible) {
      const key = item.batchName && item.batchName !== "untitled" ? item.batchName : "";
      if (!map.has(key)) {
        map.set(key, {
          key,
          title: key || null,
          items: [],
          completed: 0,
          averagePercent: 0,
          hasActive: false,
        });
      }
      const group = map.get(key)!;
      group.items.push(item);
      if (item.status === "completed") group.completed += 1;
      if (item.status === "active" || item.status === "queued") group.hasActive = true;
    }

    const list = [...map.values()];
    for (const group of list) {
      group.averagePercent =
        group.items.reduce(
          (sum, item) => sum + (item.status === "completed" ? 100 : clampPercent(item.percent)),
          0,
        ) / group.items.length;
    }

    list.sort((a, b) => {
      if (!a.title && b.title) return 1;
      if (a.title && !b.title) return -1;
      return (a.items[0]?.createdAt ?? 0) - (b.items[0]?.createdAt ?? 0);
    });
    // Groups with live downloads float to the top.
    list.sort((a, b) => Number(b.hasActive) - Number(a.hasActive));
    return list;
  }, [items, queueFilter, search]);

  const hasPaused = items.some((item) => item.status === "paused");
  const hasRunning = items.some(
    (item) => item.status === "active" || item.status === "queued",
  );
  const hasFinished = items.some(
    (item) => item.status === "completed" || item.status === "cancelled",
  );
  const hasFailed = items.some((item) => item.status === "error");

  function toggleGroup(key: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Stable identity so memoised rows do not re-render on every progress event.
  const guard = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      console.error(describeError(error));
    }
  }, []);

  // Apply one queue command to every item in a group, in order. Sequential
  // calls keep the pause/kill path predictable instead of racing the backend.
  const runGroup = useCallback(
    (targets: Item[], action: (id: string) => Promise<unknown>) => {
      void (async () => {
        for (const target of targets) {
          try {
            await action(target.id);
          } catch (error) {
            console.error(describeError(error));
          }
        }
      })();
    },
    [],
  );

  const [menu, setMenu] = useState<{ x: number; y: number; item: Item } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{
    x: number;
    y: number;
    group: Group;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeGroupMenu = useCallback(() => setGroupMenu(null), []);

  const copy = useCallback(
    async (text: string) => {
      if (await copyText(text)) {
        setToast(t("copied"));
        window.setTimeout(() => setToast(null), 1600);
      }
    },
    [t],
  );

  // Also stable: `memo` on the row compares props by identity.
  const openMenu = useCallback((event: React.MouseEvent, item: Item) => {
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY, item });
  }, []);

  return (
    <div className="view">
      <div className="toolbar">
        <input
          className="search-input"
          placeholder={t("search")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="head-actions">
          <button
            className="ghost-btn"
            onClick={() => void guard(pauseAll)}
            disabled={!hasRunning}
          >
            ❚❚ {t("pauseAll")}
          </button>
          <button
            className="ghost-btn"
            onClick={() => void guard(resumeAll)}
            disabled={!hasPaused}
          >
            ▶ {t("resumeAll")}
          </button>
          <button
            className="ghost-btn"
            onClick={() => void guard(retryFailed)}
            disabled={!hasFailed}
          >
            ↻ {t("retryFailed")}
          </button>
          <button
            className="ghost-btn"
            onClick={() => void guard(clearFinished)}
            disabled={!hasFinished}
          >
            {t("clearFinished")}
          </button>
          <button
            className="ghost-btn danger"
            onClick={() => void guard(clearAll)}
            disabled={items.length === 0}
          >
            🗑 {t("removeAll")}
          </button>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">⇣</div>
          <p>{t("queueEmpty")}</p>
          <p className="muted small">{t("queueHint")}</p>
        </div>
      ) : (
        groups.map((group) => {
          const key = group.key || "__singles__";
          const open = !collapsed.has(key);
          return (
            <div className={`accordion ${open ? "open" : ""}`} key={key}>
              <button
                className="accordion-head"
                onClick={() => toggleGroup(key)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setMenu(null);
                  setGroupMenu({
                    x: event.clientX,
                    y: event.clientY,
                    group,
                  });
                }}
              >
                <span className="chev">{open ? "▾" : "▸"}</span>
                <span className="group-icon">{group.title ? "📁" : "🎬"}</span>
                <span className="group-name">{group.title ?? t("singleVideosGroup")}</span>
                <span className="group-progress">
                  <span className="progress-track slim">
                    <span
                      className={`progress-fill ${group.hasActive ? "active" : "completed"}`}
                      style={{ width: `${group.averagePercent}%` }}
                    />
                  </span>
                </span>
                <span className="group-count muted small">
                  {group.completed}/{group.items.length}
                </span>
              </button>
              {open && (
                <div className="accordion-body">
                  {group.items.map((item) => (
                    <QueueRow key={item.id} item={item} onAction={guard} onMenu={openMenu} />
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={buildMenu(menu.item, t, guard, copy)}
          onClose={closeMenu}
        />
      )}
      {groupMenu && (
        <ContextMenu
          x={groupMenu.x}
          y={groupMenu.y}
          items={buildGroupMenu(groupMenu.group, t, runGroup)}
          onClose={closeGroupMenu}
        />
      )}
      {toast && <div className="saved-toast">{toast}</div>}
    </div>
  );
}

const QueueRow = memo(function QueueRow({
  item,
  onAction,
  onMenu,
}: {
  item: Item;
  onAction: (action: () => Promise<unknown>) => Promise<void>;
  onMenu: (event: React.MouseEvent, item: Item) => void;
}) {
  const { t } = useI18n();
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [start, setStart] = useState(item.scheduleStart ?? "");
  const [end, setEnd] = useState(item.scheduleEnd ?? "");

  const percent = clampPercent(item.percent);
  const running = item.status === "active";
  const canSchedule =
    item.status === "queued" || item.status === "scheduled" || item.status === "paused";

  return (
    <div
      className={`dl-card ${item.status}`}
      onContextMenu={(event) => onMenu(event, item)}
    >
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
