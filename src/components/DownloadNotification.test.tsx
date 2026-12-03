import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DownloadNotification } from "./DownloadNotification";
import { DownloadManagerProvider, useDownloadManager } from "@/lib/download-manager";
import { AppInstallProvider, useAppInstall } from "@/lib/app-install";

vi.mock("@/lib/pwa", async (original) => ({
  ...(await original<typeof import("@/lib/pwa")>()),
  registerAppWorker: vi.fn().mockResolvedValue(undefined),
}));

const downloadVideoMock = vi.fn();
const measurePwaPackageBytesMock = vi.fn();

vi.mock("@/lib/downloads", async (original) => ({
  ...(await original<typeof import("@/lib/downloads")>()),
  downloadVideo: (...args: unknown[]) => downloadVideoMock(...args),
  measurePwaPackageBytes: (...args: unknown[]) => measurePwaPackageBytesMock(...args),
}));

function TriggerControls() {
  const manager = useDownloadManager();
  const install = useAppInstall();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          void manager.startMediaDownload({
            id: "ep-1",
            title: "Episode 1",
            animeTitle: "Black Clover",
            poster: null,
            sourceUrl: "https://cdn.example.com/ep1.mp4",
          })
        }
      >
        Start Media Download
      </button>
      <button type="button" onClick={() => void install.requestInstall()}>
        Install Website App
      </button>
    </div>
  );
}

describe("Chrome-style DownloadNotification", () => {
  beforeEach(() => {
    localStorage.clear();
    downloadVideoMock.mockReset();
    measurePwaPackageBytesMock.mockReset();
  });

  afterEach(cleanup);

  it("shows live progress without fake completion, then displays File downloaded, name, size, and Open after finishing", async () => {
    let resolveDownload!: (val: {
      id: string;
      title: string;
      animeTitle: string;
      poster: null;
      sourceUrl: string;
      size: number;
      savedAt: number;
      fileName: string;
    }) => void;

    downloadVideoMock.mockImplementation(
      (
        meta: {
          id: string;
          title: string;
          animeTitle: string;
          sourceUrl: string;
          fileName: string;
        },
        onProgress: (pct: number | null, got?: number, total?: number | null) => void,
      ) =>
        new Promise((resolve) => {
          onProgress(40, 4 * 1024 * 1024, 10 * 1024 * 1024);
          resolveDownload = resolve;
          void meta;
        }),
    );

    const onOpenTask = vi.fn();
    render(
      <DownloadManagerProvider onOpenTask={onOpenTask}>
        <AppInstallProvider>
          <TriggerControls />
          <DownloadNotification />
        </AppInstallProvider>
      </DownloadManagerProvider>,
    );

    fireEvent.click(screen.getByText("Start Media Download"));

    // While downloading: progress shown, NO fake "File downloaded" and NO "Open" button
    expect(screen.getByText("Downloading… 40%")).toBeInTheDocument();
    expect(screen.getByText("Black Clover - Episode 1.mp4")).toBeInTheDocument();
    expect(screen.queryByText("File downloaded")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();

    // Complete genuine download
    await act(async () => {
      resolveDownload({
        id: "ep-1",
        title: "Episode 1",
        animeTitle: "Black Clover",
        poster: null,
        sourceUrl: "https://cdn.example.com/ep1.mp4",
        size: 10 * 1024 * 1024,
        savedAt: Date.now(),
        fileName: "Black Clover - Episode 1.mp4",
      });
    });

    expect(screen.getByText("File downloaded")).toBeInTheDocument();
    expect(screen.getByText("Black Clover - Episode 1.mp4")).toBeInTheDocument();
    expect(screen.getByText("10.0 MB")).toBeInTheDocument();

    const openBtn = screen.getByRole("button", { name: "Open" });
    fireEvent.click(openBtn);
    expect(onOpenTask).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "ep-1",
        kind: "media",
        fileName: "Black Clover - Episode 1.mp4",
      }),
    );
  });

  it("shows File downloaded with real measured size and Open button only after PWA appinstalled fires", async () => {
    measurePwaPackageBytesMock.mockResolvedValue(204800); // 200 KB

    const onOpenTask = vi.fn();
    render(
      <DownloadManagerProvider onOpenTask={onOpenTask}>
        <AppInstallProvider>
          <TriggerControls />
          <DownloadNotification />
        </AppInstallProvider>
      </DownloadManagerProvider>,
    );

    const promptEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(promptEvent, {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    act(() => {
      window.dispatchEvent(promptEvent);
    });

    await act(async () => {
      fireEvent.click(screen.getByText("Install Website App"));
    });

    // Before appinstalled fires: downloading app state, NOT fake "File downloaded"
    expect(screen.getByText("Downloading app…")).toBeInTheDocument();
    expect(screen.getByText("Goku Streaming App")).toBeInTheDocument();
    expect(screen.queryByText("File downloaded")).toBeNull();

    // Browser fires genuine appinstalled event
    await act(async () => {
      window.dispatchEvent(new Event("appinstalled"));
    });

    expect(screen.getByText("File downloaded")).toBeInTheDocument();
    expect(screen.getByText("Goku Streaming App")).toBeInTheDocument();
    expect(screen.getByText("200 KB")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpenTask).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "app", fileName: "Goku Streaming App" }),
    );
  });
});
