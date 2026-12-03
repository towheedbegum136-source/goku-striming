import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  FastForward,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { useI18n } from "@/lib/i18n";
import { parseVideoUrl } from "@/lib/video";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, "0");
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${ss}`;
  }
  return `${m}:${ss}`;
}

type PlayerEngine =
  | { type: "loading" }
  | { type: "native"; src: string; isProxiedDrive: boolean }
  | { type: "youtube"; src: string }
  | { type: "vimeo"; src: string }
  | { type: "iframe"; src: string; maskDriveCorner: boolean }
  | { type: "unsupported" };

function buildYouTubeApiSrc(baseSrc: string): string {
  const u = new URL(baseSrc);
  u.searchParams.set("enablejsapi", "1");
  u.searchParams.set("controls", "0");
  u.searchParams.set("rel", "0");
  u.searchParams.set("modestbranding", "1");
  u.searchParams.set("playsinline", "1");
  u.searchParams.set("iv_load_policy", "3");
  if (typeof window !== "undefined") {
    u.searchParams.set("origin", window.location.origin);
  }
  return u.toString();
}

function buildVimeoApiSrc(baseSrc: string): string {
  const u = new URL(baseSrc);
  u.searchParams.set("controls", "0");
  u.searchParams.set("playsinline", "1");
  u.searchParams.set("title", "0");
  u.searchParams.set("byline", "0");
  u.searchParams.set("portrait", "0");
  return u.toString();
}

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type WebkitVideoEl = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

export function EpisodeVideo({
  episodeId,
  url,
  title,
  initialTime,
  onPlaybackProgress,
}: {
  episodeId?: string;
  url: string;
  title: string;
  initialTime?: number | undefined;
  onPlaybackProgress?: (info: {
    currentTime: number;
    duration: number;
    event: "play" | "progress" | "pause" | "ended";
  }) => void;
}) {
  const parsed = useMemo(() => parseVideoUrl(url), [url]);
  const { t } = useI18n();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ytPlayerIdRef = useRef(`gs-yt-${Math.random().toString(36).slice(2, 9)}`);
  const appliedInitialSeekRef = useRef(false);
  const onProgressRef = useRef(onPlaybackProgress);
  onProgressRef.current = onPlaybackProgress;
  const latestMetricsRef = useRef({ currentTime: 0, duration: 0, playing: false });

  const [engine, setEngine] = useState<PlayerEngine>(() => {
    if (parsed.kind === "unsupported") return { type: "unsupported" };
    if (parsed.kind === "file") return { type: "native", src: parsed.src, isProxiedDrive: false };
    if (parsed.provider === "YouTube")
      return { type: "youtube", src: buildYouTubeApiSrc(parsed.src) };
    if (parsed.provider === "Vimeo") return { type: "vimeo", src: buildVimeoApiSrc(parsed.src) };
    if (parsed.provider === "Google Drive") return { type: "loading" };
    return { type: "iframe", src: parsed.src, maskDriveCorner: false };
  });

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [hoverPercent, setHoverPercent] = useState<number | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);

  // Resolve Google Drive streams through authenticated backend proxy so playback stays inside Goku Streaming with full controls
  useEffect(() => {
    if (parsed.kind !== "iframe" || parsed.provider !== "Google Drive") return;
    let cancelled = false;

    const resolveDriveStream = async () => {
      setEngine({ type: "loading" });
      try {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          if (!cancelled) setFailed(true);
          return;
        }
        const idToken = await currentUser.getIdToken();
        const res = await fetch("/api/playback-ticket", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            episodeId: episodeId ?? "episode",
            url,
          }),
        });
        if (!res.ok) {
          throw new Error("Ticket request failed");
        }
        const data = (await res.json()) as { streamUrl?: string };
        if (!data.streamUrl) {
          throw new Error("No stream URL returned");
        }
        if (!cancelled) {
          setEngine({ type: "native", src: data.streamUrl, isProxiedDrive: true });
        }
      } catch {
        if (!cancelled) {
          setEngine({ type: "iframe", src: parsed.src, maskDriveCorner: true });
        }
      }
    };

    void resolveDriveStream();
    return () => {
      cancelled = true;
    };
  }, [parsed, episodeId, url, attempt]);

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (playing && !isDraggingSeek) {
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [playing, isDraggingSeek]);

  useEffect(() => {
    if (!playing || isDraggingSeek) {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setControlsVisible(true);
    } else {
      scheduleHideControls();
    }
  }, [playing, isDraggingSeek, scheduleHideControls]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Track native fullscreen changes across browsers
  useEffect(() => {
    const onFsChange = () => {
      const fdoc = document as FullscreenDoc;
      const active = Boolean(fdoc.fullscreenElement || fdoc.webkitFullscreenElement);
      setIsFullscreen(active || pseudoFullscreen);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, [pseudoFullscreen]);

  // Bidirectional postMessage control for YouTube and Vimeo embeds
  const postToIframe = useCallback((payload: unknown) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify(payload), "*");
  }, []);

  useEffect(() => {
    if (engine.type !== "youtube" && engine.type !== "vimeo") return;

    const handleMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }

      if (engine.type === "youtube") {
        if (msg["event"] === "infoDelivery" && msg["info"] && typeof msg["info"] === "object") {
          const info = msg["info"] as Record<string, unknown>;
          if (typeof info["duration"] === "number" && info["duration"] > 0) {
            setDuration(info["duration"]);
            latestMetricsRef.current.duration = info["duration"];
            if (
              !appliedInitialSeekRef.current &&
              initialTime &&
              initialTime > 1 &&
              initialTime < info["duration"] - 5
            ) {
              appliedInitialSeekRef.current = true;
              postToIframe({ event: "command", func: "seekTo", args: [initialTime, true] });
              setCurrentTime(initialTime);
              latestMetricsRef.current.currentTime = initialTime;
            }
          }
          if (typeof info["currentTime"] === "number" && !isDraggingSeek) {
            setCurrentTime(info["currentTime"]);
            latestMetricsRef.current.currentTime = info["currentTime"];
            if (latestMetricsRef.current.playing) {
              onProgressRef.current?.({
                currentTime: info["currentTime"],
                duration: latestMetricsRef.current.duration,
                event: "progress",
              });
            }
          }
          if (typeof info["playerState"] === "number") {
            const st = info["playerState"];
            const nextPlaying = st === 1;
            const prevPlaying = latestMetricsRef.current.playing;
            latestMetricsRef.current.playing = nextPlaying;
            setPlaying(nextPlaying);
            setBuffering(st === 3);
            if (st === 1 && !prevPlaying) {
              onProgressRef.current?.({
                currentTime: latestMetricsRef.current.currentTime,
                duration: latestMetricsRef.current.duration,
                event: "play",
              });
            } else if (st === 2 && prevPlaying) {
              onProgressRef.current?.({
                currentTime: latestMetricsRef.current.currentTime,
                duration: latestMetricsRef.current.duration,
                event: "pause",
              });
            } else if (st === 0) {
              onProgressRef.current?.({
                currentTime: latestMetricsRef.current.currentTime,
                duration: latestMetricsRef.current.duration,
                event: "ended",
              });
            }
          }
          if (typeof info["muted"] === "boolean") setMuted(info["muted"]);
          if (typeof info["volume"] === "number") setVolume(info["volume"] / 100);
        }
      } else if (engine.type === "vimeo") {
        const evt = msg["event"];
        const data = msg["data"] as Record<string, unknown> | undefined;
        if (evt === "ready") {
          postToIframe({ method: "addEventListener", value: "play" });
          postToIframe({ method: "addEventListener", value: "pause" });
          postToIframe({ method: "addEventListener", value: "timeupdate" });
          postToIframe({ method: "addEventListener", value: "ended" });
          postToIframe({ method: "getDuration" });
        } else if (evt === "play") {
          setPlaying(true);
          setBuffering(false);
          latestMetricsRef.current.playing = true;
          onProgressRef.current?.({
            currentTime: latestMetricsRef.current.currentTime,
            duration: latestMetricsRef.current.duration,
            event: "play",
          });
        } else if (evt === "pause" || evt === "ended") {
          setPlaying(false);
          latestMetricsRef.current.playing = false;
          onProgressRef.current?.({
            currentTime: latestMetricsRef.current.currentTime,
            duration: latestMetricsRef.current.duration,
            event: evt === "ended" ? "ended" : "pause",
          });
        } else if (evt === "timeupdate" && data) {
          if (typeof data["duration"] === "number" && data["duration"] > 0) {
            setDuration(data["duration"]);
            latestMetricsRef.current.duration = data["duration"];
          }
          if (typeof data["seconds"] === "number" && !isDraggingSeek) {
            setCurrentTime(data["seconds"]);
            latestMetricsRef.current.currentTime = data["seconds"];
            onProgressRef.current?.({
              currentTime: data["seconds"],
              duration: latestMetricsRef.current.duration,
              event: "progress",
            });
          }
        } else if (msg["method"] === "getDuration" && typeof msg["value"] === "number") {
          setDuration(msg["value"]);
          latestMetricsRef.current.duration = msg["value"];
          if (
            !appliedInitialSeekRef.current &&
            initialTime &&
            initialTime > 1 &&
            initialTime < msg["value"] - 5
          ) {
            appliedInitialSeekRef.current = true;
            postToIframe({ method: "setCurrentTime", value: initialTime });
            setCurrentTime(initialTime);
            latestMetricsRef.current.currentTime = initialTime;
          }
        }
      }
    };

    window.addEventListener("message", handleMessage);

    let ytPoll: ReturnType<typeof setInterval> | null = null;
    if (engine.type === "youtube") {
      ytPoll = setInterval(() => {
        postToIframe({ event: "listening", id: ytPlayerIdRef.current });
      }, 600);
    }

    return () => {
      window.removeEventListener("message", handleMessage);
      if (ytPoll) clearInterval(ytPoll);
    };
  }, [engine.type, initialTime, isDraggingSeek, postToIframe]);

  const showFeedback = useCallback((label: string) => {
    setSeekFeedback(label);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setSeekFeedback(null), 700);
  }, []);

  const togglePlay = useCallback(() => {
    scheduleHideControls();
    if (engine.type === "native") {
      const v = videoRef.current;
      if (!v) return;
      if (v.paused || v.ended) {
        void v.play().catch(() => {});
      } else {
        v.pause();
      }
    } else if (engine.type === "youtube") {
      postToIframe({
        event: "command",
        func: playing ? "pauseVideo" : "playVideo",
        args: [],
      });
      setPlaying((p) => !p);
    } else if (engine.type === "vimeo") {
      postToIframe({ method: playing ? "pause" : "play" });
      setPlaying((p) => !p);
    }
  }, [engine.type, playing, postToIframe, scheduleHideControls]);

  const seekTo = useCallback(
    (targetSeconds: number, feedbackLabel?: string) => {
      scheduleHideControls();
      const maxDur = duration > 0 ? duration : Math.max(targetSeconds, currentTime);
      const clamped = Math.max(0, Math.min(maxDur, targetSeconds));
      setCurrentTime(clamped);
      if (feedbackLabel) showFeedback(feedbackLabel);

      if (engine.type === "native") {
        const v = videoRef.current;
        if (v) v.currentTime = clamped;
      } else if (engine.type === "youtube") {
        postToIframe({ event: "command", func: "seekTo", args: [clamped, true] });
      } else if (engine.type === "vimeo") {
        postToIframe({ method: "setCurrentTime", value: clamped });
      }
    },
    [currentTime, duration, engine.type, postToIframe, scheduleHideControls, showFeedback],
  );

  const seekBy = useCallback(
    (deltaSeconds: number, label: string) => {
      seekTo(currentTime + deltaSeconds, label);
    },
    [currentTime, seekTo],
  );

  const applyVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(1, nextVolume));
      setVolume(clamped);
      const nextMuted = clamped === 0;
      setMuted(nextMuted);

      if (engine.type === "native") {
        const v = videoRef.current;
        if (v) {
          try {
            v.volume = clamped;
          } catch {
            // Ignore read-only volume errors on iOS Safari
          }
          v.muted = nextMuted;
        }
      } else if (engine.type === "youtube") {
        postToIframe({ event: "command", func: "setVolume", args: [Math.round(clamped * 100)] });
        postToIframe({ event: "command", func: nextMuted ? "mute" : "unMute", args: [] });
      } else if (engine.type === "vimeo") {
        postToIframe({ method: "setVolume", value: clamped });
        postToIframe({ method: "setMuted", value: nextMuted });
      }
    },
    [engine.type, postToIframe],
  );

  const toggleMute = useCallback(() => {
    scheduleHideControls();
    const nextMuted = !muted;
    setMuted(nextMuted);
    const nextVol = nextMuted ? volume : volume === 0 ? 0.7 : volume;
    if (!nextMuted && volume === 0) setVolume(0.7);

    if (engine.type === "native") {
      const v = videoRef.current;
      if (v) {
        v.muted = nextMuted;
        if (!nextMuted) {
          try {
            v.volume = nextVol;
          } catch {
            // Ignore iOS read-only volume
          }
        }
      }
    } else if (engine.type === "youtube") {
      postToIframe({ event: "command", func: nextMuted ? "mute" : "unMute", args: [] });
    } else if (engine.type === "vimeo") {
      postToIframe({ method: "setMuted", value: nextMuted });
    }
  }, [engine.type, muted, postToIframe, scheduleHideControls, volume]);

  const toggleFullscreen = useCallback(async () => {
    scheduleHideControls();
    const fdoc = document as FullscreenDoc;
    const container = containerRef.current as FullscreenEl | null;
    const video = videoRef.current as WebkitVideoEl | null;

    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      setIsFullscreen(false);
      return;
    }

    if (fdoc.fullscreenElement || fdoc.webkitFullscreenElement) {
      if (fdoc.exitFullscreen) await fdoc.exitFullscreen().catch(() => {});
      else if (fdoc.webkitExitFullscreen) fdoc.webkitExitFullscreen();
      return;
    }

    if (container?.requestFullscreen) {
      try {
        await container.requestFullscreen();
        return;
      } catch {
        // Fall through to vendor / iOS video fallback
      }
    }
    if (container?.webkitRequestFullscreen) {
      try {
        await container.webkitRequestFullscreen();
        return;
      } catch {
        // Fall through
      }
    }
    if (engine.type === "native" && video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen();
        return;
      } catch {
        // Fall through
      }
    }

    // CSS fullscreen fallback (e.g. iOS Safari with iframe embeds)
    setPseudoFullscreen(true);
    setIsFullscreen(true);
  }, [engine.type, pseudoFullscreen, scheduleHideControls]);

  // Seek bar pointer scrubbing (mouse + touch)
  const calcPercentFromClientX = useCallback((clientX: number): number => {
    const bar = seekBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSeek(true);
    const pct = calcPercentFromClientX(e.clientX);
    setHoverPercent(pct);
    const target = pct * duration;
    setCurrentTime(target);
    if (engine.type === "native" && videoRef.current) {
      videoRef.current.currentTime = target;
    }
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pct = calcPercentFromClientX(e.clientX);
    setHoverPercent(pct);
    if (!isDraggingSeek || duration <= 0) return;
    const target = pct * duration;
    setCurrentTime(target);
    if (engine.type === "native" && videoRef.current) {
      videoRef.current.currentTime = target;
    }
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSeek) return;
    setIsDraggingSeek(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (duration > 0) {
      const pct = calcPercentFromClientX(e.clientX);
      seekTo(pct * duration);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (engine.type === "iframe" || engine.type === "loading" || engine.type === "unsupported")
      return;
    if (e.key === " " || e.key.toLowerCase() === "k") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
      e.preventDefault();
      seekBy(-10, "-10s");
    } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
      e.preventDefault();
      seekBy(10, "+10s");
    } else if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      toggleMute();
    } else if (e.key.toLowerCase() === "f") {
      e.preventDefault();
      void toggleFullscreen();
    }
  };

  if (engine.type === "unsupported" || failed) {
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <AlertTriangle className="size-9 text-destructive" />
        <p className="font-semibold">{t(failed ? "videoFailed" : "videoUnsupported")}</p>
        {failed && (
          <Button
            variant="glass"
            size="sm"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            <RotateCcw />
            {t("retry")}
          </Button>
        )}
      </div>
    );
  }

  if (engine.type === "loading") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black/90 text-muted-foreground">
        <Loader2 className="size-8 animate-spin text-primary" />
        <p className="text-xs font-medium tracking-wide">Loading Goku Player…</p>
      </div>
    );
  }

  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const hasCustomTimeline =
    engine.type === "native" || engine.type === "youtube" || engine.type === "vimeo";

  const wrapperClass = pseudoFullscreen
    ? "fixed inset-0 z-50 flex h-screen w-screen flex-col items-center justify-center bg-black select-none"
    : "group relative h-full w-full overflow-hidden bg-black select-none";

  return (
    <div
      ref={containerRef}
      role="region"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerMove={scheduleHideControls}
      onMouseLeave={() => {
        if (playing && !isDraggingSeek) setControlsVisible(false);
      }}
      aria-label={`Video player: ${title}`}
      className={wrapperClass}
    >
      {engine.type === "native" ? (
        <video
          key={`${attempt}:${engine.src}`}
          ref={videoRef}
          src={engine.src}
          aria-label={title}
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          className="h-full w-full bg-black object-contain"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (Number.isFinite(v.duration)) {
              setDuration(v.duration);
              latestMetricsRef.current.duration = v.duration;
              if (
                !appliedInitialSeekRef.current &&
                initialTime &&
                initialTime > 1 &&
                initialTime < v.duration - 5
              ) {
                appliedInitialSeekRef.current = true;
                v.currentTime = initialTime;
                setCurrentTime(initialTime);
                latestMetricsRef.current.currentTime = initialTime;
              }
            }
          }}
          onDurationChange={(e) => {
            const v = e.currentTarget;
            if (Number.isFinite(v.duration)) {
              setDuration(v.duration);
              latestMetricsRef.current.duration = v.duration;
            }
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (!isDraggingSeek) setCurrentTime(v.currentTime);
            latestMetricsRef.current.currentTime = v.currentTime;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
            if (!v.paused) {
              onProgressRef.current?.({
                currentTime: v.currentTime,
                duration: Number.isFinite(v.duration) ? v.duration : 0,
                event: "progress",
              });
            }
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onPlay={(e) => {
            const v = e.currentTarget;
            setPlaying(true);
            setBuffering(false);
            latestMetricsRef.current.playing = true;
            onProgressRef.current?.({
              currentTime: v.currentTime,
              duration: Number.isFinite(v.duration) ? v.duration : 0,
              event: "play",
            });
          }}
          onPause={(e) => {
            const v = e.currentTarget;
            setPlaying(false);
            latestMetricsRef.current.playing = false;
            onProgressRef.current?.({
              currentTime: v.currentTime,
              duration: Number.isFinite(v.duration) ? v.duration : 0,
              event: "pause",
            });
          }}
          onWaiting={() => setBuffering(true)}
          onCanPlay={() => setBuffering(false)}
          onEnded={(e) => {
            const v = e.currentTarget;
            setPlaying(false);
            latestMetricsRef.current.playing = false;
            onProgressRef.current?.({
              currentTime: v.currentTime,
              duration: Number.isFinite(v.duration) ? v.duration : 0,
              event: "ended",
            });
          }}
          onVolumeChange={(e) => {
            const v = e.currentTarget;
            setMuted(v.muted);
            setVolume(v.volume);
          }}
          onError={() => {
            if (engine.isProxiedDrive && parsed.kind === "iframe") {
              setEngine({ type: "iframe", src: parsed.src, maskDriveCorner: true });
            } else {
              setFailed(true);
            }
          }}
        />
      ) : (
        <iframe
          key={`${attempt}:${engine.src}`}
          ref={iframeRef}
          src={engine.src}
          title={title}
          className="h-full w-full border-0"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          onLoad={() => {
            if (engine.type === "youtube") {
              postToIframe({ event: "listening", id: ytPlayerIdRef.current });
            } else if (engine.type === "vimeo") {
              postToIframe({ method: "addEventListener", value: "ready" });
            } else {
              onProgressRef.current?.({ currentTime: 0, duration: 0, event: "play" });
            }
          }}
        />
      )}

      {/* Mask Google Drive's top-right external pop-out button if Drive falls back to embed */}
      {engine.type === "iframe" && engine.maskDriveCorner && (
        <div
          aria-hidden
          className="pointer-events-auto absolute right-0 top-0 z-20 flex h-14 w-16 items-center justify-end bg-black/85 pr-3"
          title="Goku Streaming"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-brand shadow-glow" />
        </div>
      )}

      {/* Interactive video surface overlay for custom timeline engines */}
      {hasCustomTimeline && (
        <div
          className="absolute inset-0 z-10 cursor-pointer"
          onPointerUp={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.pointerType === "touch") {
              setControlsVisible((v) => !v);
              scheduleHideControls();
            } else {
              togglePlay();
            }
          }}
          onDoubleClick={(e) => {
            if (e.target !== e.currentTarget) return;
            void toggleFullscreen();
          }}
        />
      )}

      {/* Center Play / Buffering / Seek Feedback Overlay */}
      {hasCustomTimeline && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          {buffering ? (
            <div className="flex size-16 items-center justify-center rounded-full bg-black/65 backdrop-blur-md">
              <Loader2 className="size-8 animate-spin text-primary" />
            </div>
          ) : seekFeedback ? (
            <div className="rounded-full border border-primary/40 bg-black/75 px-5 py-2 font-display text-sm font-bold text-white shadow-glow backdrop-blur-md">
              {seekFeedback}
            </div>
          ) : !playing ? (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={t("play")}
              className="pointer-events-auto flex size-16 items-center justify-center rounded-full bg-brand text-white shadow-glow transition hover:scale-105 active:scale-95 sm:size-20"
            >
              <Play className="ml-1 size-8 fill-current sm:size-9" />
            </button>
          ) : null}
        </div>
      )}

      {/* YouTube-Style Control Bar with Goku Streaming Branding */}
      {hasCustomTimeline ? (
        <div
          className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 pb-2.5 pt-10 transition-opacity duration-200 sm:px-4 sm:pb-3 ${
            controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Draggable Progress / Seek Bar */}
          <div
            ref={seekBarRef}
            role="slider"
            tabIndex={0}
            aria-label={t("seek")}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
            onPointerDown={handleSeekPointerDown}
            onPointerMove={handleSeekPointerMove}
            onPointerUp={handleSeekPointerUp}
            onPointerCancel={handleSeekPointerUp}
            onPointerLeave={() => {
              if (!isDraggingSeek) setHoverPercent(null);
            }}
            className="group/seek relative mb-2 flex h-5 w-full cursor-pointer touch-none items-center"
          >
            {hoverPercent !== null && duration > 0 && (
              <div
                style={{ left: `${hoverPercent * 100}%` }}
                className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md border border-border bg-card/95 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow-md"
              >
                {formatTime(hoverPercent * duration)}
              </div>
            )}
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/25 transition-all group-hover/seek:h-2">
              <div
                style={{ width: `${bufferedPct}%` }}
                className="absolute inset-y-0 left-0 rounded-full bg-white/35"
              />
              <div
                style={{ width: `${playedPct}%` }}
                className="absolute inset-y-0 left-0 rounded-full bg-brand"
              />
            </div>
            <div
              style={{ left: `${playedPct}%` }}
              className={`pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-white transition-transform ${
                isDraggingSeek ? "scale-125" : "scale-90 group-hover/seek:scale-110"
              }`}
            />
          </div>

          {/* Bottom Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-white sm:gap-2">
            <div className="flex items-center gap-0.5 sm:gap-1.5">
              {/* Play / Pause */}
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? t("pause") : t("play")}
                title={playing ? t("pause") : t("play")}
                className="flex size-9 items-center justify-center rounded-lg text-white transition hover:bg-white/15 active:scale-95"
              >
                {playing ? (
                  <Pause className="size-5 fill-current" />
                ) : (
                  <Play className="size-5 fill-current" />
                )}
              </button>

              {/* -10s Rewind */}
              <button
                type="button"
                onClick={() => seekBy(-10, "-10s")}
                aria-label={t("rewind10s")}
                title={t("rewind10s")}
                className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-white transition hover:bg-white/15 active:scale-95"
              >
                <RotateCcw className="size-4" />
                <span>10s</span>
              </button>

              {/* +10s Forward */}
              <button
                type="button"
                onClick={() => seekBy(10, "+10s")}
                aria-label={t("forward10s")}
                title={t("forward10s")}
                className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-white transition hover:bg-white/15 active:scale-95"
              >
                <RotateCw className="size-4" />
                <span>10s</span>
              </button>

              {/* +10m Forward */}
              <button
                type="button"
                onClick={() => seekBy(600, "+10m")}
                aria-label={t("forward10m")}
                title={t("forward10m")}
                className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-electric transition hover:bg-white/15 active:scale-95"
              >
                <FastForward className="size-4" />
                <span>10m</span>
              </button>

              {/* Volume Control */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? t("unmute") : t("mute")}
                  title={muted ? t("unmute") : t("mute")}
                  className="flex size-9 items-center justify-center rounded-lg text-white transition hover:bg-white/15 active:scale-95"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="size-5" />
                  ) : volume < 0.5 ? (
                    <Volume1 className="size-5" />
                  ) : (
                    <Volume2 className="size-5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  aria-label={t("volume")}
                  value={muted ? 0 : volume}
                  onChange={(e) => applyVolume(Number(e.target.value))}
                  className="h-1.5 w-12 cursor-pointer accent-primary sm:w-16 md:w-20"
                />
              </div>

              {/* Current Time / Total Duration */}
              <span className="ml-1 text-xs font-medium tabular-nums text-white/90 sm:text-sm">
                {formatTime(currentTime)} <span className="text-white/50">/</span>{" "}
                {formatTime(duration)}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Fullscreen */}
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? t("exitFullscreen") : t("fullscreen")}
                title={isFullscreen ? t("exitFullscreen") : t("fullscreen")}
                className="flex size-9 items-center justify-center rounded-lg text-white transition hover:bg-white/15 active:scale-95"
              >
                {isFullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Minimal Fullscreen bar when embedded iframe fallback is active */
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 py-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-white/75">
            Goku <span className="text-brand">Streaming</span>
          </span>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? t("exitFullscreen") : t("fullscreen")}
            className="pointer-events-auto flex size-8 items-center justify-center rounded-lg bg-black/60 text-white transition hover:bg-white/20"
          >
            {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          </button>
        </div>
      )}
    </div>
  );
}
