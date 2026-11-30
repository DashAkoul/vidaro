import { describe, expect, it } from "vitest";

import { isTauriRuntime, shortUpdateError, updatePercent } from "./updater-utils";

describe("updater utilities", () => {
  it("detects the desktop bridge", () => {
    expect(isTauriRuntime()).toBe(false);
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(isTauriRuntime()).toBe(true);
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("calculates bounded download percentages", () => {
    expect(updatePercent(0, 100)).toBe(0);
    expect(updatePercent(50, 100)).toBe(50);
    expect(updatePercent(200, 100)).toBe(100);
    expect(updatePercent(12, 0)).toBe(0);
  });

  it("condenses update errors to one readable line", () => {
    const error = new Error("network\n  timeout\n retry later");
    expect(shortUpdateError(error)).toBe("network timeout retry later");
    expect(shortUpdateError("x".repeat(300), 20)).toHaveLength(20);
  });
});
