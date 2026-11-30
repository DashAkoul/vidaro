import type { MouseEvent as ReactMouseEvent } from "react";

import { useI18n } from "../../lib/i18n";
import type { Item } from "../../lib/types";
import type { Group, Guard } from "./model";
import { QueueRow } from "./QueueRow";

interface QueueGroupProps {
  group: Group;
  open: boolean;
  guard: Guard;
  onToggle: () => void;
  onGroupMenu: (event: ReactMouseEvent, group: Group) => void;
  onRowMenu: (event: ReactMouseEvent, item: Item) => void;
}

export function QueueGroup({
  group,
  open,
  guard,
  onToggle,
  onGroupMenu,
  onRowMenu,
}: QueueGroupProps) {
  const { t } = useI18n();

  return (
    <div className={`accordion ${open ? "open" : ""}`}>
      <button
        className="accordion-head"
        onClick={onToggle}
        onContextMenu={(event) => onGroupMenu(event, group)}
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
            <QueueRow key={item.id} item={item} onAction={guard} onMenu={onRowMenu} />
          ))}
        </div>
      )}
    </div>
  );
}
