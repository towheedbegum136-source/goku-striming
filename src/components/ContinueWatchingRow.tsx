import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { AnimeImage } from "./AnimeImage";
import { formatPlaybackTimestamp, type WatchHistoryItem } from "@/lib/watch-history";

export function ContinueWatchingRow({
  title,
  items,
  onRemove,
}: {
  title: string;
  items: WatchHistoryItem[];
  onRemove?: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncButtons = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    syncButtons();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncButtons);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, syncButtons]);

  const scroll = (dir: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.78), behavior: "smooth" });
  };

  if (items.length === 0) return null;

  return (
    <section aria-label={title} className="mx-auto mb-10 max-w-7xl px-4 md:px-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-3 text-2xl font-extrabold md:text-3xl">
          <span className="h-8 w-1.5 shrink-0 rounded bg-brand" />
          <span className="truncate">{title}</span>
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="Scroll continue watching left"
            disabled={!canLeft}
            onClick={() => scroll(-1)}
            className="flex size-8 items-center justify-center rounded-full border border-border bg-card transition hover:border-primary disabled:opacity-35 md:size-9"
          >
            <ChevronLeft className="size-4 md:size-5" />
          </button>
          <button
            type="button"
            aria-label="Scroll continue watching right"
            disabled={!canRight}
            onClick={() => scroll(1)}
            className="flex size-8 items-center justify-center rounded-full border border-border bg-card transition hover:border-primary disabled:opacity-35 md:size-9"
          >
            <ChevronRight className="size-4 md:size-5" />
          </button>
        </div>
      </div>

      <div
        ref={ref}
        onScroll={syncButtons}
        className="no-scrollbar -mx-4 flex touch-pan-x touch-pan-y snap-x snap-proximity gap-3.5 overflow-x-auto overscroll-x-contain scroll-smooth px-4 pb-3 [-webkit-overflow-scrolling:touch] sm:gap-4 md:mx-0 md:px-0"
      >
        {items.map((item) => {
          const pct =
            item.duration_seconds > 0
              ? Math.min(
                  100,
                  Math.max(3, Math.round((item.progress_seconds / item.duration_seconds) * 100)),
                )
              : item.progress_seconds > 0
                ? 15
                : 0;
          const timeLabel =
            item.duration_seconds > 0
              ? `${formatPlaybackTimestamp(item.progress_seconds)} / ${formatPlaybackTimestamp(item.duration_seconds)}`
              : item.progress_seconds > 0
                ? formatPlaybackTimestamp(item.progress_seconds)
                : "Resume";

          return (
            <div key={item.id} className="group relative w-44 shrink-0 snap-start sm:w-48 lg:w-56">
              <Link
                to="/watch/$episodeId"
                params={{ episodeId: item.episode_id }}
                search={item.progress_seconds >= 2 ? { t: Math.floor(item.progress_seconds) } : {}}
                className="block overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-primary/60 hover:shadow-glow"
              >
                <div className="relative aspect-[3/4] overflow-hidden bg-muted">
                  <AnimeImage
                    src={item.thumbnail_url}
                    alt={item.anime_title}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="flex size-12 items-center justify-center rounded-full bg-brand/90 text-white shadow-glow transition duration-300 group-hover:scale-110">
                      <Play className="ml-0.5 size-5 fill-current" />
                    </span>
                  </div>
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
                    <span className="rounded bg-black/65 px-1.5 py-0.5 backdrop-blur-sm">
                      Ep {item.episode_number}
                    </span>
                    <span className="rounded bg-black/65 px-1.5 py-0.5 tabular-nums backdrop-blur-sm">
                      {timeLabel}
                    </span>
                  </div>
                  {pct > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                      <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
                <div className="space-y-1 p-3">
                  <h3 className="line-clamp-1 font-semibold">{item.anime_title}</h3>
                  <p className="line-clamp-1 text-xs text-muted-foreground">{item.episode_title}</p>
                </div>
              </Link>
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove ${item.anime_title} from Continue Watching`}
                  title="Remove from Continue Watching"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onRemove(item.id);
                  }}
                  className="absolute right-2 top-2 z-10 flex size-7 items-center justify-center rounded-full bg-black/70 text-white/85 backdrop-blur-sm transition hover:bg-destructive hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
