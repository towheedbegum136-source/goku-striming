import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { getEpisodeWithAnime } from "@/lib/anime";
import { useAuth } from "@/lib/auth";
import { EpisodeVideo } from "@/components/EpisodeVideo";
import { DownloadButton } from "@/components/DownloadButton";
import { isDownloadable } from "@/lib/downloads";
import { saveWatchProgress } from "@/lib/watch-history";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { VersionBadge } from "@/components/AnimeCard";

export const Route = createFileRoute("/watch/$episodeId")({
  validateSearch: (s: Record<string, unknown>): { t?: number } => {
    const raw = Number(s["t"]);
    return Number.isFinite(raw) && raw > 0 ? { t: Math.floor(raw) } : {};
  },
  head: () => ({
    meta: [
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
      { title: "Watch — Goku Streaming" },
      { name: "description", content: "Watch this episode on Goku Streaming." },
      { property: "og:title", content: "Watch — Goku Streaming" },
      { property: "og:description", content: "Now streaming on Goku Streaming." },
    ],
  }),
  component: Watch,
});

function Watch() {
  const { episodeId } = Route.useParams();
  const { t: resumeAt } = Route.useSearch();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { user, loading: authLoading, openAuthModal } = useAuth();
  const promptedRef = useRef(false);
  const lastSavedAtRef = useRef(0);
  const recordedInitialRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user && !promptedRef.current) {
      promptedRef.current = true;
      openAuthModal({ mode: "login", title: t("loginToWatch") });
    }
    if (user) {
      promptedRef.current = false;
    }
  }, [authLoading, user, openAuthModal, t]);

  const { data, isLoading } = useQuery({
    queryKey: ["episode", episodeId, user?.uid ?? "anon"],
    queryFn: () => getEpisodeWithAnime(episodeId),
    enabled: Boolean(!authLoading && user),
  });

  const epData = data?.ep;

  const persistProgress = useCallback(
    (info: {
      currentTime: number;
      duration: number;
      event: "play" | "progress" | "pause" | "ended";
    }) => {
      if (!user || !epData) return;
      const now = Date.now();
      if (info.event === "progress" && now - lastSavedAtRef.current < 10_000) {
        return;
      }
      lastSavedAtRef.current = now;
      void saveWatchProgress({
        anime_id: epData.anime_id,
        episode_id: epData.id,
        anime_title: epData.anime.title,
        episode_title: epData.title,
        episode_number: epData.episode_number,
        thumbnail_url: epData.anime.thumbnail_url,
        progress_seconds: info.currentTime,
        duration_seconds: info.duration,
      })
        .then(() => qc.invalidateQueries({ queryKey: ["continue-watching", user.uid] }))
        .catch(() => {});
    },
    [epData, qc, user],
  );

  // Record opening an episode for Continue Watching even before user seeks or if player is a third-party iframe
  useEffect(() => {
    if (!user || !epData) return;
    if (recordedInitialRef.current === epData.id) return;
    recordedInitialRef.current = epData.id;
    lastSavedAtRef.current = Date.now();
    void saveWatchProgress({
      anime_id: epData.anime_id,
      episode_id: epData.id,
      anime_title: epData.anime.title,
      episode_title: epData.title,
      episode_number: epData.episode_number,
      thumbnail_url: epData.anime.thumbnail_url,
      progress_seconds: resumeAt ?? 0,
      duration_seconds: 0,
    })
      .then(() => qc.invalidateQueries({ queryKey: ["continue-watching", user.uid] }))
      .catch(() => {});
  }, [epData, qc, resumeAt, user]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <div className="aspect-video animate-pulse rounded-2xl bg-card" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 md:px-6">
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-glow">
          <div className="flex aspect-video flex-col items-center justify-center gap-4 bg-background/90 p-6 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-glow">
              <Lock className="size-8" />
            </div>
            <div className="max-w-md space-y-2">
              <h1 className="text-2xl font-extrabold">{t("loginToWatch")}</h1>
              <p className="text-sm text-muted-foreground">{t("loginToWatchDesc")}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <Button variant="hero" size="lg" onClick={() => openAuthModal({ mode: "login" })}>
                {t("login")}
              </Button>
              <Button variant="glass" size="lg" onClick={() => openAuthModal({ mode: "register" })}>
                {t("register")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading)
    return (
      <div className="mx-auto max-w-5xl p-6">
        <div className="aspect-video animate-pulse rounded-2xl bg-card" />
      </div>
    );
  if (!data)
    return (
      <div className="p-16 text-center">
        <h1 className="text-2xl font-bold">{t("notFound")}</h1>
      </div>
    );

  const { ep, siblings } = data;
  const idx = siblings.findIndex((s) => s.id === ep.id);
  const prev = idx > 0 ? siblings[idx - 1] : null;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-6 md:px-6">
      <Link
        to="/anime/$id"
        params={{ id: ep.anime_id }}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" /> {t("backToAnime")}
      </Link>
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-glow">
        <div className="aspect-video bg-background">
          <EpisodeVideo
            key={`${ep.id}:${ep.video_url}`}
            episodeId={ep.id}
            url={ep.video_url}
            title={ep.title}
            initialTime={resumeAt}
            onPlaybackProgress={persistProgress}
          />
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <p className="text-sm text-muted-foreground">
            {ep.anime.title} · {t("episode")} {ep.episode_number}
          </p>
          <h1 className="text-2xl font-bold">{ep.title}</h1>
          <VersionBadge audio={ep.audio_language} version={ep.version} />
        </div>
        {isDownloadable(ep.video_url) && (
          <DownloadButton
            id={ep.id}
            title={ep.title}
            animeTitle={ep.anime.title}
            poster={ep.anime.thumbnail_url}
            url={ep.video_url}
          />
        )}
      </div>
      <div className="mt-6 flex justify-between gap-3">
        {prev ? (
          <Button asChild variant="glass">
            <Link to="/watch/$episodeId" params={{ episodeId: prev.id }}>
              <ChevronLeft />
              {t("prev")}
            </Link>
          </Button>
        ) : (
          <Button variant="glass" disabled>
            <ChevronLeft />
            {t("prev")}
          </Button>
        )}
        {next ? (
          <Button asChild variant="hero">
            <Link to="/watch/$episodeId" params={{ episodeId: next.id }}>
              {t("next")}
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <Button variant="hero" disabled>
            {t("next")}
            <ChevronRight />
          </Button>
        )}
      </div>
    </div>
  );
}
