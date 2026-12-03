import { AlertCircle, CheckCircle2, Download, FileVideo, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDownloadManager, type DownloadTask } from "@/lib/download-manager";
import { formatFileSize } from "@/lib/downloads";

function DownloadNotificationCard({ task }: { task: DownloadTask }) {
  const { cancelDownload, dismissTask, openTask } = useDownloadManager();

  const isDownloading = task.status === "downloading";
  const isCompleted = task.status === "completed";
  const isFailed = task.status === "failed";

  const sizeLabel = isCompleted
    ? task.fileSize !== null
      ? formatFileSize(task.fileSize)
      : "Installed"
    : isDownloading
      ? task.totalBytes
        ? `${formatFileSize(task.receivedBytes)} / ${formatFileSize(task.totalBytes)}`
        : task.receivedBytes > 0
          ? formatFileSize(task.receivedBytes)
          : "Preparing download…"
      : (task.error ?? "Download failed");

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto overflow-hidden rounded-2xl border border-primary/35 bg-card/95 text-card-foreground shadow-glow backdrop-blur-xl transition-all"
    >
      <div className="flex items-center gap-3 p-3.5 sm:p-4">
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
            isCompleted
              ? "bg-emerald-500/15 text-emerald-400"
              : isFailed
                ? "bg-destructive/15 text-destructive"
                : "bg-primary/15 text-primary"
          }`}
        >
          {isCompleted ? (
            <CheckCircle2 className="size-5" />
          ) : isFailed ? (
            <AlertCircle className="size-5" />
          ) : task.kind === "app" ? (
            <Smartphone className="size-5 animate-pulse motion-reduce:animate-none" />
          ) : (
            <Download className="size-5 animate-bounce motion-reduce:animate-none" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold tracking-wide text-foreground">
              {isCompleted
                ? "File downloaded"
                : isFailed
                  ? "Download failed"
                  : task.kind === "app"
                    ? "Downloading app…"
                    : task.progressPct !== null
                      ? `Downloading… ${task.progressPct}%`
                      : "Downloading…"}
            </p>
          </div>
          <p
            className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-semibold text-foreground"
            title={task.fileName}
          >
            {task.kind === "media" && <FileVideo className="size-3.5 shrink-0 text-primary" />}
            <span className="truncate">{task.fileName}</span>
          </p>
          <p className="truncate text-xs tabular-nums text-muted-foreground">{sizeLabel}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isCompleted && (
            <Button
              type="button"
              variant="hero"
              size="sm"
              onClick={() => openTask(task)}
              className="min-h-[36px] rounded-full px-4 text-xs font-bold"
            >
              Open
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={isDownloading ? `Cancel ${task.fileName}` : `Dismiss ${task.fileName}`}
            onClick={() => (isDownloading ? cancelDownload(task.id) : dismissTask(task.id))}
            className="size-8 rounded-full text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {isDownloading && (
        <div className="h-1 w-full overflow-hidden bg-secondary/70">
          {task.progressPct !== null ? (
            <div
              className="h-full bg-brand transition-[width] duration-200"
              style={{ width: `${Math.max(4, task.progressPct)}%` }}
            />
          ) : (
            <div className="h-full w-1/2 animate-pulse bg-brand" />
          )}
        </div>
      )}
    </div>
  );
}

export function DownloadNotification() {
  const { tasks } = useDownloadManager();
  if (tasks.length === 0) return null;

  return (
    <aside
      aria-label="Download notifications"
      className="pointer-events-none fixed inset-x-3 bottom-[4.75rem] z-50 flex flex-col gap-2.5 sm:inset-x-auto sm:bottom-6 sm:right-5 sm:w-[390px]"
    >
      {tasks.slice(-2).map((task) => (
        <DownloadNotificationCard key={task.id} task={task} />
      ))}
    </aside>
  );
}
