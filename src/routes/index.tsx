import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  Play,
  ArrowRight,
  Sparkles,
  Info,
  Swords,
  Compass,
  Wand2,
  Laugh,
  Heart,
  Rocket,
  Tag,
} from "lucide-react";
import homeVideo from "@/assets/hero-goku-upload.mp4.asset.json";
import homeVideoWebm from "@/assets/hero-goku-upload.webm.asset.json";
import homePoster from "@/assets/hero-goku-poster.jpg.asset.json";
import { Button } from "@/components/ui/button";
import { AnimeCard } from "@/components/AnimeCard";
import { ContinueWatchingRow } from "@/components/ContinueWatchingRow";
import { PosterRow } from "@/components/PosterRow";
import { getFirstPublishedEpisodeId, listAnime, type AnimeWithEps } from "@/lib/anime";
import { featuredCatalog } from "@/lib/catalog";
import {
  listContinueWatching,
  removeContinueWatching,
  subscribeContinueWatching,
  type WatchHistoryItem,
} from "@/lib/watch-history";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Goku Streaming — Your anime. Full power." },
      {
        name: "description",
        content:
          "Explore the Goku Streaming anime library, available episode languages, and Goku visuals.",
      },
      { property: "og:title", content: "Goku Streaming — Your anime. Full power." },
      { property: "og:description", content: "Your favourite anime in one neon-lit library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { t } = useI18n();
  const { user, isAdmin, requireAuth } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: anime = [], isLoading } = useQuery({ queryKey: ["anime"], queryFn: listAnime });
  const { data: rawContinueWatching = [] } = useQuery({
    queryKey: ["continue-watching", user?.uid ?? "anon"],
    queryFn: listContinueWatching,
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeContinueWatching(user.uid, (items) => {
      qc.setQueryData(["continue-watching", user.uid], items);
    });
    return () => unsub();
  }, [qc, user]);

  const continueWatching =
    !isLoading && anime.length > 0
      ? rawContinueWatching.filter((item) => anime.some((a) => a.id === item.anime_id))
      : rawContinueWatching;

  const handleRemoveContinueWatching = (entryId: string) => {
    if (!user) return;
    qc.setQueryData<WatchHistoryItem[]>(["continue-watching", user.uid], (prev) =>
      (prev ?? []).filter((item) => item.id !== entryId),
    );
    void removeContinueWatching(entryId).catch(() => {});
  };

  const featured = anime.find((a) => a.featured && a.published) ?? anime.find((a) => a.published);
  const featuredAnime = featuredCatalog(anime);

  const genreRows: { genre: string; items: AnimeWithEps[] }[] = [];
  const genreMap = new Map<string, AnimeWithEps[]>();
  for (const item of anime) {
    for (const g of item.genres) {
      const bucket = genreMap.get(g) ?? [];
      bucket.push(item);
      genreMap.set(g, bucket);
    }
  }
  for (const [genre, items] of genreMap.entries()) {
    if (items.length > 0) genreRows.push({ genre, items });
  }

  const handleFeaturedWatch = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!featured) return;
    e.preventDefault();
    requireAuth(
      async () => {
        const epId = await getFirstPublishedEpisodeId(featured.id);
        if (epId) {
          await navigate({ to: "/watch/$episodeId", params: { episodeId: epId } });
        } else {
          await navigate({ to: "/anime/$id", params: { id: featured.id } });
        }
      },
      { title: featured.title },
    );
  };

  return (
    <>
      <section className="relative isolate min-h-[82vh] overflow-hidden md:min-h-[88vh]">
        <video
          aria-label="Goku hero background video"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={homePoster.url}
          className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover"
        >
          <source src={homeVideo.url} type="video/mp4" />
          <source src={homeVideoWebm.url} type="video/webm" />
        </video>
        <div className="pointer-events-none absolute inset-0 -z-10 bg-background/20" />
        <div className="absolute inset-0 -z-10 bg-hero-side" />
        <div className="absolute inset-0 -z-10 bg-hero-fade" />
        <div className="mx-auto flex min-h-[82vh] max-w-7xl flex-col justify-end px-4 pb-12 pt-28 md:min-h-[88vh] md:justify-center md:px-6 md:pb-10 md:pt-32">
          <div className="max-w-xl animate-rise">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/50 bg-primary/10 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-primary">
              <Sparkles className="size-4" /> {t("heroTag")}
            </span>
            <h1 className="mt-6 text-5xl font-black leading-[0.95] md:text-7xl">
              {t("heroLine1")}
              <br />
              <span className="text-brand">{t("heroLine2")}</span>
            </h1>
            {featured ? (
              <div className="mt-6 space-y-2">
                <p className="text-xs font-bold uppercase tracking-widest text-electric">
                  Featured
                </p>
                <h2 className="text-2xl font-bold">{featured.title}</h2>
                <p className="line-clamp-3 text-muted-foreground">{featured.description}</p>
              </div>
            ) : (
              <p className="mt-6 text-lg text-muted-foreground">{t("heroDesc")}</p>
            )}
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="hero" size="xl">
                {featured ? (
                  <Link to="/anime/$id" params={{ id: featured.id }} onClick={handleFeaturedWatch}>
                    <Play className="fill-current" />
                    {t("watchNow")}
                  </Link>
                ) : (
                  <Link to="/anime" search={{ genre: "" }}>
                    <Play className="fill-current" />
                    {t("watchNow")}
                  </Link>
                )}
              </Button>
              <Button asChild variant="glass" size="xl">
                {featured ? (
                  <Link to="/anime/$id" params={{ id: featured.id }}>
                    <Info />
                    {t("details")}
                  </Link>
                ) : (
                  <Link to="/anime" search={{ genre: "" }}>
                    {t("browseAll")}
                    <ArrowRight />
                  </Link>
                )}
              </Button>
            </div>
          </div>
        </div>
      </section>

      <Categories />

      {user && continueWatching.length > 0 && (
        <ContinueWatchingRow
          title={t("continueWatching")}
          items={continueWatching}
          onRemove={handleRemoveContinueWatching}
        />
      )}

      {featuredAnime.length > 0 && <PosterRow title={t("featured")} items={featuredAnime} />}

      {isLoading ? (
        <section className="mx-auto mb-12 max-w-7xl px-4 md:px-6">
          <h2 className="mb-6 flex items-center gap-3 text-3xl font-extrabold">
            <span className="h-8 w-1.5 rounded bg-brand" />
            {t("latest")}
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-card" />
            ))}
          </div>
        </section>
      ) : anime.length === 0 ? (
        <section className="mx-auto max-w-7xl px-4 md:px-6">
          <div className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
            <p>{t("noAnime")}</p>
            {isAdmin && (
              <Button asChild variant="hero" className="mt-4">
                <Link to="/admin">{t("noAnimeAdmin")}</Link>
              </Button>
            )}
          </div>
        </section>
      ) : (
        <>
          <PosterRow
            title={t("latest")}
            items={anime}
            action={
              <Link
                to="/anime"
                search={{ genre: "" }}
                className="flex items-center gap-1 text-sm text-primary"
              >
                {t("browseAll")} <ArrowRight className="size-4" />
              </Link>
            }
          />

          {genreRows.slice(0, 6).map(({ genre, items }) => (
            <PosterRow
              key={genre}
              title={genre}
              items={items}
              action={
                <Link
                  to="/anime"
                  search={{ genre }}
                  className="flex items-center gap-1 text-sm text-primary"
                >
                  {t("browseAll")} <ArrowRight className="size-4" />
                </Link>
              }
            />
          ))}

          <section className="mx-auto mt-6 max-w-7xl px-4 pb-6 md:px-6">
            <div className="mb-6 flex items-end justify-between">
              <h2 className="flex items-center gap-3 text-2xl font-extrabold md:text-3xl">
                <span className="h-8 w-1.5 rounded bg-brand" />
                {t("browseAll")}
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {anime.map((a) => (
                <AnimeCard key={a.id} anime={a} />
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}

const DEFAULT_GENRES = ["Action", "Adventure", "Fantasy", "Comedy", "Drama", "Sci-Fi"];
const GENRE_ICON: Record<string, typeof Swords> = {
  action: Swords,
  adventure: Compass,
  fantasy: Wand2,
  comedy: Laugh,
  drama: Heart,
  "sci-fi": Rocket,
  scifi: Rocket,
};

function Categories() {
  const { t } = useI18n();
  const { data: anime = [] } = useQuery({ queryKey: ["anime"], queryFn: listAnime });
  const counts = new Map<string, number>();
  for (const a of anime) for (const g of a.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
  const genres = [...new Set([...DEFAULT_GENRES, ...counts.keys()])].slice(0, 8);

  return (
    <section className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="flex items-center gap-3 text-3xl font-extrabold">
            <span className="h-8 w-1.5 rounded bg-brand" />
            {t("categories")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{t("categoriesDesc")}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {genres.map((g) => {
          const Icon = GENRE_ICON[g.toLowerCase()] ?? Tag;
          const n = counts.get(g) ?? 0;
          return (
            <Link
              key={g}
              to="/anime"
              search={{ genre: g }}
              className="group flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/60 hover:shadow-[0_0_30px_-10px_var(--primary)] sm:gap-4 sm:p-5"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition group-hover:scale-110 sm:size-12">
                <Icon className="size-5 sm:size-6" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-bold">{g}</span>
                <span className="block text-xs text-muted-foreground">{n} anime</span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
