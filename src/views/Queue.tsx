import { useCallback, useMemo, useState } from "react";

import ContextMenu from "../components/ContextMenu";
import { useApp } from "../lib/app-context";
import {
  clearAll,
  clearFinished,
  describeError,
  pauseAll,
  resumeAll,
  retryFailed,
} from "../lib/api";
import { copyText } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import type { Item } from "../lib/types";
import { QueueGroup } from "./queue/QueueGroup";
import {
  buildGroupMenu,
  buildGroups,
  buildMenu,
  type Group,
} from "./queue/model";

export default function Queue() {
  const { t } = useI18n();
  const { items, queueFilter } = useApp();
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; item: Item } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{
    x: number;
    y: number;
    group: Group;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const groups = useMemo(
    () => buildGroups(items, queueFilter, search),
    [items, queueFilter, search],
  );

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

  const openGroupMenu = useCallback((event: React.MouseEvent, group: Group) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu(null);
    setGroupMenu({ x: event.clientX, y: event.clientY, group });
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
          <button className="ghost-btn" onClick={() => void guard(pauseAll)} disabled={!hasRunning}>
            ❚❚ {t("pauseAll")}
          </button>
          <button className="ghost-btn" onClick={() => void guard(resumeAll)} disabled={!hasPaused}>
            ▶ {t("resumeAll")}
          </button>
          <button className="ghost-btn" onClick={() => void guard(retryFailed)} disabled={!hasFailed}>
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
            <QueueGroup
              key={key}
              group={group}
              open={open}
              guard={guard}
              onToggle={() => toggleGroup(key)}
              onGroupMenu={openGroupMenu}
              onRowMenu={openMenu}
            />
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
