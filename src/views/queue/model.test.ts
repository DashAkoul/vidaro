import { describe, expect, it } from "vitest";

import type { Item } from "../../lib/types";
import { buildGroups } from "./model";

function item(overrides: Partial<Item>): Item {
  return {
    id: "id",
    url: "https://www.youtube.com/watch?v=abc",
    videoId: "abc",
    title: "Video",
    index: null,
    dir: "C:\\Downloads",
    prefix: "",
    quality: "best",
    audioOnly: false,
    batchName: "untitled",
    status: "queued",
    percent: 0,
    speedBps: 0,
    etaSecs: 0,
    totalBytes: 0,
    downloadedBytes: 0,
    stage: "download",
    error: null,
    outputPath: null,
    createdAt: 0,
    scheduleStart: null,
    scheduleEnd: null,
    pausedBy: null,
    ...overrides,
  };
}

describe("buildGroups", () => {
  it("groups by batch, counts completions and keeps live batches first", () => {
    const groups = buildGroups(
      [
        item({ id: "a1", batchName: "Course", status: "active", percent: 50, createdAt: 1 }),
        item({ id: "a2", batchName: "Course", status: "completed", percent: 100, createdAt: 2 }),
        item({ id: "b1", batchName: "Mix", status: "paused", percent: 20 }),
        item({ id: "s1", batchName: "untitled", status: "queued", createdAt: 3 }),
      ],
      "all",
      "",
    );

    expect(groups.map((group) => group.key)).toEqual(["Course", "", "Mix"]);
    expect(groups[0].completed).toBe(1);
    expect(groups[0].averagePercent).toBe(75);
    expect(groups[0].hasActive).toBe(true);
    expect(groups[1].title).toBeNull();
  });

  it("applies the tab filter and searches title or batch", () => {
    const items = [
      item({ id: "1", batchName: "Course", status: "paused", title: "Intro" }),
      item({ id: "2", batchName: "Course", status: "active", title: "Setup" }),
      item({ id: "3", batchName: "Other", status: "paused", title: "Outro" }),
    ];

    expect(buildGroups(items, "paused", "")).toHaveLength(2);
    const found = buildGroups(items, "all", "COURSE");
    expect(found).toHaveLength(1);
    expect(found[0].items.map((entry) => entry.id)).toEqual(["1", "2"]);
  });
});
