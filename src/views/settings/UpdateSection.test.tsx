import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { I18nContext, translate } from "../../lib/i18n";
import { UpdateSection } from "./UpdateSection";

const state = vi.hoisted(() => ({
  value: {
    phase: "available" as "idle" | "available" | "downloading" | "error",
    currentVersion: "2.4.0",
    availableVersion: "2.5.0",
    notes: "Faster downloads",
    publishedAt: "2026-02-01T00:00:00Z",
    progress: 0,
    error: null as string | null,
    supported: true,
    checkNow: vi.fn(),
    install: vi.fn(),
    restart: vi.fn(),
  },
}));

vi.mock("../../lib/app-context", () => ({
  useApp: () => ({ info: { version: "2.4.0" } }),
}));

vi.mock("../../lib/updater-context", () => ({
  useUpdater: () => state.value,
}));

function renderSection() {
  return render(
    <I18nContext.Provider value={{ t: (key, vars) => translate("en", key, vars) }}>
      <UpdateSection />
    </I18nContext.Provider>,
  );
}

describe("UpdateSection", () => {
  beforeEach(() => {
    state.value = {
      phase: "available",
      currentVersion: "2.4.0",
      availableVersion: "2.5.0",
      notes: "Faster downloads",
      publishedAt: "2026-02-01T00:00:00Z",
      progress: 0,
      error: null,
      supported: true,
      checkNow: vi.fn(),
      install: vi.fn(),
      restart: vi.fn(),
    };
  });

  it("shows an available release and installs it on request", async () => {
    renderSection();

    expect(screen.getByText("Version 2.5.0 is available")).toBeInTheDocument();
    expect(screen.getByText("Faster downloads")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download and install" }));
    expect(state.value.install).toHaveBeenCalledOnce();
  });

  it("explains that updates need the desktop build", () => {
    state.value.supported = false;
    renderSection();

    expect(
      screen.getByText("Automatic updates are available in the installed desktop app."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled();
  });

  it("renders download progress", () => {
    state.value.phase = "downloading";
    state.value.progress = 42;
    renderSection();
    expect(screen.getByText("Downloading update… 42%")).toBeInTheDocument();
  });

  it("shows the updater error", () => {
    state.value.phase = "error";
    state.value.error = "signature mismatch";
    renderSection();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Update failed: signature mismatch",
    );
  });
});
