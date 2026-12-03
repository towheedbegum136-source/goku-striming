import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  buildDownloadFileName,
  downloadVideo,
  measurePwaPackageBytes,
  type DownloadMeta,
} from "./downloads";

export type DownloadTaskStatus = "downloading" | "completed" | "failed";

export type DownloadTask = {
  id: string;
  kind: "media" | "app";
  title: string;
  animeTitle?: string;
  fileName: string;
  status: DownloadTaskStatus;
  progressPct: number | null;
  receivedBytes: number;
  totalBytes: number | null;
  fileSize: number | null;
  error?: string;
};

export type StartMediaDownloadInput = {
  id: string;
  title: string;
  animeTitle: string;
  poster: string | null;
  sourceUrl: string;
};

type DownloadManagerContextValue = {
  tasks: DownloadTask[];
  activeTask: DownloadTask | null;
  startMediaDownload(input: StartMediaDownloadInput): Promise<DownloadMeta | null>;
  startAppDownload(fileName?: string): void;
  completeAppDownload(): Promise<void>;
  cancelAppDownload(): void;
  cancelDownload(id: string): void;
  dismissTask(id: string): void;
  openTask(task: DownloadTask): void;
  getTaskState(id: string): DownloadTask | undefined;
};

const DownloadManagerContext = createContext<DownloadManagerContextValue | null>(null);

export const APP_DOWNLOAD_TASK_ID = "goku-streaming-app";

export function DownloadManagerProvider({
  children,
  onOpenTask,
}: {
  children: ReactNode;
  onOpenTask?: (task: DownloadTask) => void;
}) {
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const controllers = useRef(new Map<string, AbortController>());

  const upsertTask = useCallback((next: DownloadTask) => {
    setTasks((prev) => {
      const idx = prev.findIndex((item) => item.id === next.id);
      if (idx === -1) return [...prev, next];
      const copy = [...prev];
      copy[idx] = next;
      return copy;
    });
  }, []);

  const patchTask = useCallback((id: string, patch: Partial<DownloadTask>) => {
    setTasks((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const startMediaDownload = useCallback(
    async (input: StartMediaDownloadInput): Promise<DownloadMeta | null> => {
      if (controllers.current.has(input.id)) {
        return null;
      }

      const fileName = buildDownloadFileName(input.animeTitle, input.title, input.sourceUrl);
      const controller = new AbortController();
      controllers.current.set(input.id, controller);

      upsertTask({
        id: input.id,
        kind: "media",
        title: input.title,
        animeTitle: input.animeTitle,
        fileName,
        status: "downloading",
        progressPct: 0,
        receivedBytes: 0,
        totalBytes: null,
        fileSize: null,
      });

      try {
        const result = await downloadVideo(
          {
            id: input.id,
            title: input.title,
            animeTitle: input.animeTitle,
            poster: input.poster,
            sourceUrl: input.sourceUrl,
            fileName,
          },
          (pct, receivedBytes = 0, totalBytes = null) => {
            patchTask(input.id, {
              progressPct: pct,
              receivedBytes,
              totalBytes,
            });
          },
          controller.signal,
        );

        patchTask(input.id, {
          status: "completed",
          progressPct: 100,
          receivedBytes: result.size,
          totalBytes: result.size,
          fileSize: result.size,
          fileName: result.fileName || fileName,
        });

        return result;
      } catch (err) {
        if (controller.signal.aborted) {
          setTasks((prev) => prev.filter((item) => item.id !== input.id));
          return null;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Download failed — the video host may block downloads.";
        patchTask(input.id, {
          status: "failed",
          error: message,
        });
        toast.error(message);
        return null;
      } finally {
        controllers.current.delete(input.id);
      }
    },
    [patchTask, upsertTask],
  );

  const startAppDownload = useCallback(
    (fileName = "Goku Streaming App") => {
      upsertTask({
        id: APP_DOWNLOAD_TASK_ID,
        kind: "app",
        title: "Goku Streaming",
        fileName,
        status: "downloading",
        progressPct: null,
        receivedBytes: 0,
        totalBytes: null,
        fileSize: null,
      });
    },
    [upsertTask],
  );

  const completeAppDownload = useCallback(async () => {
    const measuredBytes = await measurePwaPackageBytes().catch(() => 0);
    setTasks((prev) => {
      const existing = prev.find((t) => t.id === APP_DOWNLOAD_TASK_ID);
      const base: DownloadTask = existing ?? {
        id: APP_DOWNLOAD_TASK_ID,
        kind: "app",
        title: "Goku Streaming",
        fileName: "Goku Streaming App",
        status: "completed",
        progressPct: 100,
        receivedBytes: measuredBytes,
        totalBytes: measuredBytes || null,
        fileSize: measuredBytes || null,
      };
      const updated: DownloadTask = {
        ...base,
        status: "completed",
        progressPct: 100,
        receivedBytes: measuredBytes,
        totalBytes: measuredBytes > 0 ? measuredBytes : null,
        fileSize: measuredBytes > 0 ? measuredBytes : null,
      };
      if (!existing) return [...prev, updated];
      return prev.map((t) => (t.id === APP_DOWNLOAD_TASK_ID ? updated : t));
    });
  }, []);

  const cancelAppDownload = useCallback(() => {
    setTasks((prev) => prev.filter((item) => item.id !== APP_DOWNLOAD_TASK_ID));
  }, []);

  const cancelDownload = useCallback((id: string) => {
    const controller = controllers.current.get(id);
    if (controller) {
      controller.abort();
      controllers.current.delete(id);
    }
    setTasks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const dismissTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const openTask = useCallback(
    (task: DownloadTask) => {
      if (onOpenTask) {
        onOpenTask(task);
      } else if (typeof window !== "undefined") {
        window.location.assign(
          task.kind === "media" ? `/downloads?open=${encodeURIComponent(task.id)}` : "/",
        );
      }
      dismissTask(task.id);
    },
    [dismissTask, onOpenTask],
  );

  const getTaskState = useCallback((id: string) => tasks.find((item) => item.id === id), [tasks]);

  const activeTask = tasks[tasks.length - 1] ?? null;

  const value = useMemo<DownloadManagerContextValue>(
    () => ({
      tasks,
      activeTask,
      startMediaDownload,
      startAppDownload,
      completeAppDownload,
      cancelAppDownload,
      cancelDownload,
      dismissTask,
      openTask,
      getTaskState,
    }),
    [
      tasks,
      activeTask,
      startMediaDownload,
      startAppDownload,
      completeAppDownload,
      cancelAppDownload,
      cancelDownload,
      dismissTask,
      openTask,
      getTaskState,
    ],
  );

  return (
    <DownloadManagerContext.Provider value={value}>{children}</DownloadManagerContext.Provider>
  );
}

export function useOptionalDownloadManager() {
  return useContext(DownloadManagerContext);
}

export function useDownloadManager() {
  const value = useContext(DownloadManagerContext);
  if (!value) throw new Error("useDownloadManager requires DownloadManagerProvider");
  return value;
}
