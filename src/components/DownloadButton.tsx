import { useState } from "react";
import { Check, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useOptionalDownloadManager } from "@/lib/download-manager";
import { downloadVideo, isDownloadable } from "@/lib/downloads";

type Props = {
  id: string;
  title: string;
  animeTitle: string;
  poster: string | null;
  url: string;
  compact?: boolean;
};

export function DownloadButton({ id, title, animeTitle, poster, url, compact }: Props) {
  const { user, requireAuth } = useAuth();
  const manager = useOptionalDownloadManager();
  const [localPct, setLocalPct] = useState<number | null | undefined>(undefined);
  const [localDone, setLocalDone] = useState(false);

  const ok = isDownloadable(url);
  const task = manager?.getTaskState(id);
  const pct = task ? task.progressPct : localPct;
  const done = task ? task.status === "completed" : localDone;
  const busy = task ? task.status === "downloading" : localPct !== undefined && !localDone;

  const runDownload = async () => {
    if (!ok) {
      toast.error("This video is an embedded player and can't be downloaded.");
      return;
    }
    if (manager) {
      await manager.startMediaDownload({ id, title, animeTitle, poster, sourceUrl: url });
      return;
    }

    setLocalPct(0);
    try {
      await downloadVideo({ id, title, animeTitle, poster, sourceUrl: url }, (nextPct) => {
        setLocalPct(nextPct);
      });
      setLocalDone(true);
      toast.success("File downloaded");
    } catch (e) {
      setLocalPct(undefined);
      toast.error(
        e instanceof Error ? e.message : "Download failed — the video host may block downloads.",
      );
    }
  };

  const start = () => {
    if (!user) {
      requireAuth(() => void runDownload(), { title: `${animeTitle} · ${title}` });
      return;
    }
    void runDownload();
  };

  const label = done
    ? "Downloaded"
    : busy
      ? pct === null || pct === undefined
        ? "Downloading…"
        : `${pct}%`
      : "Download";

  return (
    <Button
      type="button"
      variant="glass"
      size={compact ? "sm" : "lg"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start();
      }}
      disabled={busy}
      aria-label={`Download ${title}`}
      title={ok ? "Download video" : "Embedded player cannot be downloaded"}
    >
      {done ? (
        <Check className="text-emerald-400" />
      ) : busy ? (
        <Loader2 className="animate-spin motion-reduce:animate-none" />
      ) : (
        <Download />
      )}
      {label}
    </Button>
  );
}
