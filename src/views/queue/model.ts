import type { ContextMenuItem } from "../../components/ContextMenu";
import type { QueueFilter } from "../../lib/app-context";
import {
  cancelItem,
  openDownloadFolder,
  openFile,
  pauseItem,
  removeItem,
  resumeItem,
  retryItem,
} from "../../lib/api";
import { clampPercent } from "../../lib/format";
import type { TKey } from "../../lib/i18n";
import type { Item, ItemStatus } from "../../lib/types";

export const STATUS_LABEL: Record<ItemStatus, TKey> = {
  queued: "statusQueued",
  active: "statusActive",
  paused: "statusPaused",
  completed: "statusCompleted",
  error: "statusError",
  cancelled: "statusCancelled",
  scheduled: "statusScheduled",
};

export const STAGE_LABEL: Record<string, TKey> = {
  download: "stageDownload",
  merge: "stageMerge",
  audio: "stageAudio",
  done: "stageDone",
};

export const FILTERS: Record<QueueFilter, (item: Item) => boolean> = {
  all: () => true,
  downloading: (item) =>
    item.status === "active" || item.status === "queued" || item.status === "scheduled",
  completed: (item) => item.status === "completed",
  paused: (item) => item.status === "paused",
  failed: (item) => item.status === "error",
};

export interface Group {
  key: string;
  title: string | null;
  items: Item[];
  completed: number;
  averagePercent: number;
  hasActive: boolean;
}

export type Translate = (key: TKey, vars?: Record<string, string | number>) => string;
export type Guard = (action: () => Promise<unknown>) => Promise<void>;
export type Copy = (text: string) => Promise<void>;

/** Group the queue by batch, hiding the internal "untitled" bucket. */
export function buildGroups(
  items: Item[],
  filter: QueueFilter,
  search: string,
): Group[] {
  const query = search.trim().toLowerCase();
  const visible = items
    .filter(FILTERS[filter])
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

  const groups = [...map.values()];
  for (const group of groups) {
    group.averagePercent =
      group.items.reduce(
        (sum, item) => sum + (item.status === "completed" ? 100 : clampPercent(item.percent)),
        0,
      ) / group.items.length;
  }

  groups.sort((a, b) => {
    if (!a.title && b.title) return 1;
    if (a.title && !b.title) return -1;
    return (a.items[0]?.createdAt ?? 0) - (b.items[0]?.createdAt ?? 0);
  });
  // Groups with live downloads float to the top.
  groups.sort((a, b) => Number(b.hasActive) - Number(a.hasActive));
  return groups;
}

/**
 * Build the right-click menu for one row.
 *
 * Items are contextual: a running download offers pause/cancel, a finished one
 * offers open/copy path, and a cancelled one offers a fresh attempt. Actions
 * always go through the same `guard` used by the inline buttons, so failures
 * are reported consistently.
 */
export function buildMenu(
  item: Item,
  t: Translate,
  guard: Guard,
  copy: Copy,
): ContextMenuItem[] {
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

/**
 * The group header's right-click menu. It mirrors the per-row actions but
 * applies them to every item in the batch, so a 100-video playlist can be
 * paused or discarded in one gesture.
 */
export function buildGroupMenu(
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
