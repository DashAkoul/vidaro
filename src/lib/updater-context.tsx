/**
 * Application updates, backed by the signed Tauri updater plugin.
 *
 * The check runs shortly after launch and every six hours. Downloading is
 * always an explicit user action. After a successful install the app relaunches
 * so the new version starts immediately.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

import { isTauriRuntime, shortUpdateError, updatePercent } from "./updater-utils";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "error";

interface UpdaterContextValue {
  phase: UpdatePhase;
  currentVersion: string | null;
  availableVersion: string | null;
  notes: string | null;
  publishedAt: string | null;
  progress: number;
  error: string | null;
  supported: boolean;
  checkNow: () => Promise<void>;
  install: () => Promise<void>;
  restart: () => Promise<void>;
}

const UpdaterContext = createContext<UpdaterContextValue | null>(null);

const FIRST_CHECK_DELAY_MS = 4_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000;

export function useUpdater(): UpdaterContextValue {
  const value = useContext(UpdaterContext);
  if (!value) throw new Error("useUpdater must be used inside <UpdaterProvider>");
  return value;
}

export function UpdaterProvider({ children }: { children: ReactNode }) {
  const supported = isTauriRuntime();
  const [phase, setPhase] = useState<UpdatePhase>("idle");
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const updateRef = useRef<Update | null>(null);
  const checkingRef = useRef(false);

  const release = useCallback(() => {
    const old = updateRef.current;
    updateRef.current = null;
    if (old) void old.close().catch(() => undefined);
  }, []);

  const checkNow = useCallback(async () => {
    if (!supported || checkingRef.current) return;
    checkingRef.current = true;
    setPhase("checking");
    setError(null);
    try {
      const next = await check({ timeout: 30_000 });
      release();
      if (!next) {
        setPhase("idle");
        setAvailableVersion(null);
        setNotes(null);
        setPublishedAt(null);
        setProgress(0);
        return;
      }
      updateRef.current = next;
      setCurrentVersion(next.currentVersion);
      setAvailableVersion(next.version);
      setNotes(next.body?.trim() || null);
      setPublishedAt(next.date ?? null);
      setProgress(0);
      setPhase("available");
    } catch (cause) {
      setPhase("error");
      setError(shortUpdateError(cause));
    } finally {
      checkingRef.current = false;
    }
  }, [release, supported]);

  useEffect(() => {
    if (!supported) return;
    const timer = window.setTimeout(() => void checkNow(), FIRST_CHECK_DELAY_MS);
    const interval = window.setInterval(() => void checkNow(), CHECK_INTERVAL_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      release();
    };
  }, [checkNow, release, supported]);

  const install = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;
    setPhase("downloading");
    setProgress(0);
    setError(null);
    let downloaded = 0;
    let total = 0;
    try {
      await update.downloadAndInstall(
        (event: DownloadEvent) => {
          if (event.event === "Started") {
            total = event.data.contentLength ?? 0;
          } else if (event.event === "Progress") {
            downloaded += event.data.chunkLength;
            setProgress(updatePercent(downloaded, total));
          } else {
            setProgress(100);
          }
        },
        { restartAfterInstall: true },
      );
      setPhase("ready");
      setProgress(100);
      // Windows exits inside downloadAndInstall; this only runs on macOS/Linux.
      await relaunch().catch(() => undefined);
    } catch (cause) {
      setPhase("error");
      setError(shortUpdateError(cause));
    }
  }, []);

  const restart = useCallback(async () => {
    await relaunch();
  }, []);

  const value = useMemo<UpdaterContextValue>(
    () => ({
      phase,
      currentVersion,
      availableVersion,
      notes,
      publishedAt,
      progress,
      error,
      supported,
      checkNow,
      install,
      restart,
    }),
    [
      phase,
      currentVersion,
      availableVersion,
      notes,
      publishedAt,
      progress,
      error,
      supported,
      checkNow,
      install,
      restart,
    ],
  );

  return <UpdaterContext.Provider value={value}>{children}</UpdaterContext.Provider>;
}
