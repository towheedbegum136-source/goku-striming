import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDownloadFileName, downloadVideo, formatFileSize, isDownloadable } from "./downloads";

describe("isDownloadable", () => {
  it("allows direct video files and Google Drive links", () => {
    expect(isDownloadable("https://cdn.example.com/ep1.mp4")).toBe(true);
    expect(isDownloadable("https://drive.google.com/file/d/1AbCDefGhIjkLMN/view")).toBe(true);
  });
  it("refuses third-party embeds and empty links", () => {
    expect(isDownloadable("https://youtu.be/abcdefg")).toBe(false);
    expect(isDownloadable("https://vimeo.com/123456")).toBe(false);
    expect(isDownloadable("")).toBe(false);
  });
});

describe("formatFileSize & buildDownloadFileName", () => {
  it("formats bytes into human-readable units", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(5120)).toBe("5 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("builds safe filenames with proper extension", () => {
    expect(
      buildDownloadFileName("Dragon Ball", "Ep 1: Battle!", "https://cdn.example.com/v1.webm"),
    ).toBe("Dragon Ball - Ep 1- Battle!.webm");
  });
});

describe("downloadVideo genuine stream & native trigger", () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:goku-test-url");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("reports real progress and only triggers native browser download after stream finishes", async () => {
    const chunk1 = new Uint8Array(1024);
    const chunk2 = new Uint8Array(2048);
    let readStep = 0;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (readStep === 0) {
          controller.enqueue(chunk1);
          readStep += 1;
        } else if (readStep === 1) {
          controller.enqueue(chunk2);
          readStep += 1;
        } else {
          controller.close();
        }
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: {
          "content-length": "3072",
          "content-type": "video/mp4",
        },
      }),
    );

    const clickSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "a") {
        el.click = clickSpy;
      }
      return el;
    });

    const progressUpdates: Array<{ pct: number | null; got?: number | undefined }> = [];
    const result = await downloadVideo(
      {
        id: "ep-10",
        title: "Episode 10",
        animeTitle: "Dragon Ball Super",
        poster: null,
        sourceUrl: "https://cdn.example.com/ep10.mp4",
      },
      (pct, got) => {
        progressUpdates.push({ pct, got });
      },
    );

    expect(progressUpdates.length).toBeGreaterThanOrEqual(2);
    expect(progressUpdates[progressUpdates.length - 1]).toEqual({ pct: 100, got: 3072 });
    expect(result.size).toBe(3072);
    expect(result.fileName).toBe("Dragon Ball Super - Episode 10.mp4");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("never reports completion when the server returns an error", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    await expect(
      downloadVideo(
        {
          id: "ep-fail",
          title: "Missing",
          animeTitle: "Show",
          poster: null,
          sourceUrl: "https://cdn.example.com/missing.mp4",
        },
        vi.fn(),
      ),
    ).rejects.toThrow("Download failed (404)");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
