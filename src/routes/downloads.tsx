import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Download, Play, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildDownloadFileName,
  deleteDownload,
  formatFileSize,
  getDownloadBlob,
  listDownloads,
  triggerNativeBrowserDownload,
  type DownloadMeta,
} from "@/lib/downloads";

export const Route = createFileRoute("/downloads")({
  validateSearch: (s: Record<string, unknown>): { open?: string } =>
    typeof s["open"] === "string" && s["open"] ? { open: s["open"] } : {},
  head: () => ({
    meta: [
      { title: "Downloads — Goku Streaming" },
      { name: "description", content: "Videos saved on this device for offline playback." },
      { property: "og:title", content: "Downloads — Goku Streaming" },
      { property: "og:description", content: "Your saved Goku Streaming videos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Downloads,
});

function Downloads() {
  const { open } = Route.useSearch();
  const [items, setItems] = useState<DownloadMeta[] | null>(null);
  const [playing, setPlaying] = useState<{ url: string; title: string; fileName: string } | null>(
    null,
  );

  const load = useCallback(
    () =>
      listDownloads()
        .then(setItems)
        .catch(() => setItems([])),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (playing) URL.revokeObjectURL(playing.url);
    };
  }, [playing]);

  const play = useCallback(async (d: DownloadMeta) => {
    const blob = await getDownloadBlob(d.id);
    if (blob) {
      setPlaying({
        url: URL.createObjectURL(blob),
        title: d.title,
        fileName:
          d.fileName || buildDownloadFileName(d.animeTitle, d.title, d.sourceUrl, d.mimeType),
      });
    }
  }, []);

  const saveToDevice = async (d: DownloadMeta) => {
    const blob = await getDownloadBlob(d.id);
    if (!blob) return;
    const fileName =
      d.fileName || buildDownloadFileName(d.animeTitle, d.title, d.sourceUrl, d.mimeType);
    triggerNativeBrowserDownload(blob, fileName);
  };

  useEffect(() => {
    if (!open || !items || items.length === 0) return;
    const match = items.find((item) => item.id === open);
    if (match) {
      void play(match);
    }
  }, [open, items, play]);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-12 pt-10">
      <h1 className="mb-6 flex items-center gap-3 text-3xl font-extrabold">
        <span className="h-9 w-1.5 rounded bg-brand" />
        Downloads
      </h1>
      {playing && (
        <div className="mb-6 overflow-hidden rounded-2xl border border-border bg-card shadow-glow">
          <div className="flex items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{playing.title}</p>
              <p className="truncate text-xs text-muted-foreground">{playing.fileName}</p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setPlaying(null)}>
              <X />
            </Button>
          </div>
          <video
            src={playing.url}
            controls
            autoPlay
            playsInline
            className="aspect-video w-full bg-background"
          />
        </div>
      )}
      {items === null ? (
        <div className="h-40 animate-pulse rounded-2xl bg-card" />
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          No downloads yet. Tap Download on an episode to save it here.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 sm:flex-nowrap sm:gap-4"
            >
              {d.poster && (
                <img src={d.poster} alt="" className="h-16 w-12 shrink-0 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{d.fileName || d.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {d.animeTitle} · {formatFileSize(d.size)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  variant="hero"
                  size="sm"
                  aria-label={`Open ${d.title}`}
                  onClick={() => void play(d)}
                >
                  <Play className="size-4 fill-current" />
                  Open
                </Button>
                <Button
                  variant="glass"
                  size="icon"
                  aria-label={`Save ${d.title} to device`}
                  title="Save to device Downloads"
                  onClick={() => void saveToDevice(d)}
                >
                  <Download className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${d.title}`}
                  onClick={async () => {
                    await deleteDownload(d.id);
                    void load();
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
