import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EpisodeVideo } from "./EpisodeVideo";
import { I18nProvider } from "@/lib/i18n";

function renderPlayer(url: string, title = "Episode 1") {
  return render(
    <I18nProvider>
      <EpisodeVideo episodeId="ep-1" url={url} title={title} />
    </I18nProvider>,
  );
}

describe("EpisodeVideo YouTube-style player", () => {
  it("renders play, rewind 10s, forward 10s, forward 10m, seek bar, volume, and fullscreen controls without external links", () => {
    renderPlayer("https://cdn.example.com/episode1.mp4");

    const video = screen.getByLabelText("Episode 1") as HTMLVideoElement;
    expect(video.tagName).toBe("VIDEO");

    // Simulate metadata loaded (1 hour = 3600s)
    Object.defineProperty(video, "duration", { value: 3600, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 120, writable: true, configurable: true });
    fireEvent.loadedMetadata(video);
    fireEvent.timeUpdate(video);

    // Controls exist
    expect(screen.getAllByRole("button", { name: "Play" }).length).toBeGreaterThanOrEqual(1);
    const rewind10 = screen.getByRole("button", { name: "Rewind 10 seconds" });
    const forward10 = screen.getByRole("button", { name: "Forward 10 seconds" });
    const forward10m = screen.getByRole("button", { name: "Forward 10 minutes" });
    const muteBtn = screen.getByRole("button", { name: "Mute" });
    const fsBtn = screen.getByRole("button", { name: "Fullscreen" });
    const seekBar = screen.getByRole("slider", { name: "Seek video" });
    const volumeSlider = screen.getByRole("slider", { name: "Volume" });

    expect(seekBar).toBeInTheDocument();
    expect(volumeSlider).toBeInTheDocument();
    expect(fsBtn).toBeInTheDocument();

    // No external links anywhere in player
    expect(screen.queryByRole("link")).toBeNull();

    // Test +10s, -10s, +10m seeking
    fireEvent.click(forward10);
    expect(video.currentTime).toBe(130);

    fireEvent.click(rewind10);
    expect(video.currentTime).toBe(120);

    fireEvent.click(forward10m);
    expect(video.currentTime).toBe(720);

    // Test mute toggle
    fireEvent.click(muteBtn);
    expect(video.muted).toBe(true);
    expect(screen.getByRole("button", { name: "Unmute" })).toBeInTheDocument();

    // Test volume slider
    fireEvent.change(volumeSlider, { target: { value: "0.5" } });
    expect(video.volume).toBe(0.5);
    expect(video.muted).toBe(false);

    // Test play/pause calls
    const playSpy = vi.spyOn(video, "play").mockResolvedValue();
    fireEvent.click(screen.getAllByRole("button", { name: "Play" })[0]!);
    expect(playSpy).toHaveBeenCalled();
  });

  it("renders YouTube embed with custom controls and zero external links", () => {
    renderPlayer("https://www.youtube.com/watch?v=abcDEF12345", "YT Episode");
    const iframe = screen.getByTitle("YT Episode") as HTMLIFrameElement;
    expect(iframe.src).toContain("enablejsapi=1");
    expect(iframe.src).toContain("controls=0");
    expect(screen.getByRole("button", { name: "Forward 10 minutes" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("never renders an external link on unsupported URLs", () => {
    renderPlayer("https://example.com/bad-link", "Bad Link");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
