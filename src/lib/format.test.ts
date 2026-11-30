import { describe, expect, it } from "vitest";

import {
  clampPercent,
  formatBytes,
  formatDuration,
  formatEta,
  formatSpeed,
} from "./format";

describe("format helpers", () => {
  it("formats byte values across units", () => {
    expect(formatBytes(0)).toBe("—");
    expect(formatBytes(1_024)).toBe("1.0 KB");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
  });

  it("formats speeds with a per-second suffix", () => {
    expect(formatSpeed(0)).toBe("");
    expect(formatSpeed(2_048)).toBe("2.0 KB/s");
  });

  it("formats durations and ETAs for long downloads", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(3_661)).toBe("1:01:01");
    expect(formatEta(90)).toBe("1:30");
  });

  it("clamps percentages to the visible range", () => {
    expect(clampPercent(-4)).toBe(0);
    expect(clampPercent(42.6)).toBe(42.6);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
  });
});
