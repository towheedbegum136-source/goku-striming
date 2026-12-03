import { auth } from "./firebase";
import { parseVideoUrl } from "./video";

export type DownloadMeta = {
  id: string;
  title: string;
  animeTitle: string;
  poster: string | null;
  sourceUrl: string;
  size: number;
  savedAt: number;
  fileName?: string;
  mimeType?: string;
};

export type DownloadProgressCallback = (
  pct: number | null,
  receivedBytes?: number,
  totalBytes?: number | null,
) => void;

/** Direct video files (mp4/webm/ogg) and Google Drive videos can be saved; third-party embeds cannot. */
export function isDownloadable(url: string | null | undefined) {
  if (!url) return false;
  const parsed = parseVideoUrl(url);
  return parsed.kind === "file" || (parsed.kind === "iframe" && parsed.provider === "Google Drive");
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "Unknown size";
  }
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : idx === 1 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function buildDownloadFileName(
  animeTitle: string,
  title: string,
  sourceUrl: string,
  mimeType?: string,
): string {
  const baseRaw = [animeTitle, title]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" - ");
  const cleaned = (baseRaw || "Goku Streaming Video")
    .replace(/[\r\n"/\\?%*:|<>]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110);

  let ext = ".mp4";
  try {
    const u = new URL(sourceUrl);
    const match = u.pathname.match(/\.(mp4|webm|ogg|ogv|m4v|mov)$/i);
    if (match?.[0]) ext = match[0].toLowerCase();
  } catch {
    // Use mime-based fallback below
  }
  if (ext === ".mp4" && mimeType) {
    if (mimeType.includes("webm")) ext = ".webm";
    else if (mimeType.includes("ogg")) ext = ".ogg";
  }

  return /\.(mp4|webm|ogg|ogv|m4v|mov)$/i.test(cleaned) ? cleaned : `${cleaned}${ext}`;
}

/** Triggers a genuine browser download via an <a download> click on a local Blob URL. */
export function triggerNativeBrowserDownload(blob: Blob, fileName: string): string {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return "";
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Keep URL alive long enough for Android/desktop Chrome to finish saving the Blob.
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
  return objectUrl;
}

export async function measurePwaPackageBytes(): Promise<number> {
  if (typeof fetch !== "function") return 0;
  const urls = [
    "/manifest.json",
    "/icons/icon-192.png",
    "/icons/icon-512.png",
    "/icons/icon-maskable-512.png",
  ];
  const sizes = await Promise.all(
    urls.map(async (path) => {
      try {
        const res = await fetch(path, { method: "HEAD" });
        const len = Number(res.headers.get("content-length"));
        if (Number.isFinite(len) && len > 0) return len;
        const full = await fetch(path);
        const buf = await full.arrayBuffer();
        return buf.byteLength;
      } catch {
        return 0;
      }
    }),
  );
  return sizes.reduce((acc, n) => acc + n, 0);
}

const DB = "goku-downloads";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("meta", { keyPath: "id" });
      r.result.createObjectStore("blobs");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (t: IDBTransaction) => IDBRequest<T> | void,
): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => res(req ? req.result : (undefined as T));
    t.onerror = () => rej(t.error);
  });
}

export const listDownloads = () =>
  tx<DownloadMeta[]>(["meta"], "readonly", (t) => t.objectStore("meta").getAll()).then((l) =>
    l.sort((a, b) => b.savedAt - a.savedAt),
  );
export const getDownloadBlob = (id: string) =>
  tx<Blob | undefined>(["blobs"], "readonly", (t) => t.objectStore("blobs").get(id));
export const deleteDownload = (id: string) =>
  tx<void>(["meta", "blobs"], "readwrite", (t) => {
    t.objectStore("meta").delete(id);
    t.objectStore("blobs").delete(id);
  });

async function resolveDownloadUrl(
  episodeId: string,
  sourceUrl: string,
  fileName: string,
  signal?: AbortSignal,
): Promise<string> {
  const parsed = parseVideoUrl(sourceUrl);
  const currentUser = auth?.currentUser ?? null;

  if (currentUser) {
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/playback-ticket", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ episodeId, url: sourceUrl }),
        ...(signal ? { signal } : {}),
      });
      if (res.ok) {
        const data = (await res.json()) as { downloadUrl?: string; streamUrl?: string };
        const base = data.downloadUrl ?? data.streamUrl;
        if (base) {
          return `${base}${base.includes("?") ? "&" : "?"}filename=${encodeURIComponent(fileName)}`;
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      if (parsed.kind !== "file") {
        throw new Error("Could not authorize download for this video");
      }
    }
  }

  if (parsed.kind === "file") {
    return sourceUrl;
  }

  throw new Error("Please sign in to download this video");
}

export async function downloadVideo(
  meta: Omit<DownloadMeta, "size" | "savedAt">,
  onProgress: DownloadProgressCallback,
  signal?: AbortSignal,
): Promise<DownloadMeta> {
  if (!isDownloadable(meta.sourceUrl)) {
    throw new Error("This video link can't be downloaded");
  }

  const initialName =
    meta.fileName || buildDownloadFileName(meta.animeTitle, meta.title, meta.sourceUrl);
  const fetchUrl = await resolveDownloadUrl(meta.id, meta.sourceUrl, initialName, signal);

  const res = await fetch(fetchUrl, signal ? { signal } : {});
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (${res.status})`);
  }

  const totalHeader = Number(res.headers.get("content-length"));
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;
  const mimeType = res.headers.get("content-type") || "video/mp4";
  const finalFileName =
    meta.fileName || buildDownloadFileName(meta.animeTitle, meta.title, meta.sourceUrl, mimeType);

  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let got = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      got += value.length;
      const pct = total ? Math.min(99, Math.round((got / total) * 100)) : null;
      onProgress(pct, got, total || null);
    }
  }

  if (got === 0) {
    throw new Error("Downloaded file was empty");
  }

  const blob = new Blob(chunks, { type: mimeType });
  if (blob.size === 0) {
    throw new Error("Downloaded file was empty");
  }

  const full: DownloadMeta = {
    ...meta,
    fileName: finalFileName,
    mimeType,
    size: blob.size,
    savedAt: Date.now(),
  };

  if (typeof indexedDB !== "undefined") {
    await tx<void>(["meta", "blobs"], "readwrite", (t) => {
      t.objectStore("meta").put(full);
      t.objectStore("blobs").put(blob, meta.id);
    });
  }

  onProgress(100, blob.size, blob.size);
  triggerNativeBrowserDownload(blob, finalFileName);
  return full;
}
