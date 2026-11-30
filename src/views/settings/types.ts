/** Tab metadata stays in one place so the Settings shell remains a thin router. */
export const GROUPS = [
  { id: "general", label: "settingsTabGeneral" },
  { id: "youtube", label: "settingsTabYouTube" },
  { id: "network", label: "settingsTabNetwork" },
  { id: "tools", label: "settingsTabTools" },
  { id: "downloads", label: "settingsTabDownloads" },
  { id: "data", label: "settingsTabData" },
  { id: "extension", label: "settingsTabExtension" },
] as const;

export type SettingsGroup = (typeof GROUPS)[number]["id"];

/** Chromium-based browsers encrypt their cookie store with an app-bound key. */
export const APP_BOUND_BROWSERS = [
  "chrome",
  "chromium",
  "edge",
  "brave",
  "vivaldi",
  "opera",
];
