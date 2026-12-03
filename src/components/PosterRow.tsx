import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AnimeCard } from "./AnimeCard";
import type { AnimeWithEps } from "@/lib/anime";

export function PosterRow({
  title,
  items,
  action,
}: {
  title: string;
  items: AnimeWithEps[];
  action?: ReactNode;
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
    <section className="mx-auto mb-10 max-w-7xl px-4 md:px-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-3 text-2xl font-extrabold md:text-3xl">
          <span className="h-8 w-1.5 shrink-0 rounded bg-brand" />
          <span className="truncate">{title}</span>
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <button
            type="button"
            aria-label="Scroll left"
            disabled={!canLeft}
            onClick={() => scroll(-1)}
            className="flex size-8 items-center justify-center rounded-full border border-border bg-card transition hover:border-primary disabled:opacity-35 md:size-9"
          >
            <ChevronLeft className="size-4 md:size-5" />
          </button>
          <button
            type="button"
            aria-label="Scroll right"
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
        {items.map((a) => (
          <div key={a.id} className="w-40 shrink-0 snap-start sm:w-44 lg:w-52">
            <AnimeCard anime={a} />
          </div>
        ))}
      </div>
    </section>
  );
}
