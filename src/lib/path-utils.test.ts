import { describe, expect, it } from "vitest";

import { shortFolder } from "./path-utils";

describe("shortFolder", () => {
  it("keeps the last two path segments", () => {
    expect(shortFolder("C:\\Users\\Akoul\\AppData\\Local\\Vidaro\\extensions\\chrome")).toBe(
      "…\\extensions\\chrome",
    );
  });

  it("keeps short paths unchanged", () => {
    expect(shortFolder("C:\\Vidaro")).toBe("C:\\Vidaro");
    expect(shortFolder("/opt/vidaro")).toBe("/opt/vidaro");
  });
});
