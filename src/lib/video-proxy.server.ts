import crypto from "node:crypto";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import firebaseConfig from "../../firebase-applet-config.json";

const STREAM_SECRET =
  process.env["STREAM_SIGNING_SECRET"] || crypto.randomBytes(32).toString("hex");
const TICKET_TTL_MS = 2 * 60 * 60 * 1000;
const DRIVE_CACHE_TTL_MS = 5 * 60 * 1000;

type ResolvedDriveTarget = {
  url: string;
  cookieHeader: string;
  expiresAt: number;
};

const driveTargetCache = new Map<string, ResolvedDriveTarget>();

function getAdminAuth() {
  const app =
    getApps().length > 0 ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
  return getAuth(app);
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 unique local / link-local
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }

  return false;
}

export function extractDriveId(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (
      host !== "drive.google.com" &&
      host !== "docs.google.com" &&
      host !== "drive.usercontent.google.com"
    ) {
      return null;
    }
    const id = url.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] ?? url.searchParams.get("id");
    if (id && /^[\w-]{6,128}$/.test(id)) return id;
    return null;
  } catch {
    return null;
  }
}

function validateProxyableSource(
  rawUrl: string,
):
  | { ok: true; kind: "drive"; driveId: string; url: string }
  | { ok: true; kind: "file"; url: string }
  | { ok: false; reason: string } {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "Invalid protocol" };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Credentials in URL are not allowed" };
  }
  if (isPrivateOrBlockedHost(url.hostname)) {
    return { ok: false, reason: "Blocked host" };
  }

  const driveId = extractDriveId(url.toString());
  if (driveId) {
    return { ok: true, kind: "drive", driveId, url: url.toString() };
  }

  if (/\.(mp4|webm|ogg|ogv)$/i.test(url.pathname)) {
    return { ok: true, kind: "file", url: url.toString() };
  }

  return { ok: false, reason: "Unsupported proxy source" };
}

type TicketPayload = {
  uid: string;
  ep: string;
  url: string;
  exp: number;
};

function signTicket(payload: TicketPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", STREAM_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyTicket(ticket: string): TicketPayload | null {
  const parts = ticket.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expected = crypto.createHmac("sha256", STREAM_SECRET).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TicketPayload;
    if (
      typeof parsed.uid !== "string" ||
      typeof parsed.ep !== "string" ||
      typeof parsed.url !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isAllowedGoogleRedirect(targetUrl: string): boolean {
  try {
    const u = new URL(targetUrl);
    if (u.protocol !== "https:") return false;
    if (isPrivateOrBlockedHost(u.hostname)) return false;
    const h = u.hostname.toLowerCase();
    return (
      h === "drive.google.com" ||
      h === "drive.usercontent.google.com" ||
      h.endsWith(".googleusercontent.com") ||
      h.endsWith(".googlevideo.com") ||
      h.endsWith(".google.com")
    );
  } catch {
    return false;
  }
}

function extractConfirmUrlFromHtml(html: string, fallbackId: string): string | null {
  const formMatch = html.match(/<form[^>]+action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i);
  if (!formMatch) return null;
  const action = formMatch[1]?.replace(/&amp;/g, "&") ?? "";
  const formBody = formMatch[2] ?? "";
  if (!action) return null;

  const target = new URL(action, "https://drive.usercontent.google.com");
  const inputRegex = /<input[^>]+type="hidden"[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = inputRegex.exec(formBody)) !== null) {
    const tag = match[0];
    const nameMatch = tag.match(/name="([^"]+)"/i);
    const valMatch = tag.match(/value="([^"]*)"/i);
    if (nameMatch?.[1]) {
      target.searchParams.set(nameMatch[1], valMatch?.[1] ?? "");
    }
  }
  if (!target.searchParams.get("id")) {
    target.searchParams.set("id", fallbackId);
  }
  return target.toString();
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  allowedCheck: (url: string) => boolean,
): Promise<{ res: Response; finalUrl: string; cookieHeader: string }> {
  let currentUrl = initialUrl;
  let cookieHeader = headers["Cookie"] ?? "";

  for (let hop = 0; hop < 6; hop++) {
    if (!allowedCheck(currentUrl)) {
      throw new Error("Redirect blocked by security policy");
    }
    const reqHeaders = new Headers();
    if (headers["Range"]) reqHeaders.set("Range", headers["Range"]);
    if (cookieHeader) reqHeaders.set("Cookie", cookieHeader);
    reqHeaders.set("User-Agent", "Mozilla/5.0 (compatible; GokuStreaming/1.0)");

    const res = await fetch(currentUrl, {
      method: "GET",
      headers: reqHeaders,
      redirect: "manual",
    });

    const setCookies =
      typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    if (setCookies.length > 0) {
      const merged = setCookies.map((c) => c.split(";")[0]).filter(Boolean);
      if (merged.length > 0) cookieHeader = merged.join("; ");
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { res, finalUrl: currentUrl, cookieHeader };
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return { res, finalUrl: currentUrl, cookieHeader };
  }

  throw new Error("Too many redirects");
}

async function streamGoogleDrive(
  driveId: string,
  rangeHeader: string | null,
  downloadFileName?: string | null,
): Promise<Response> {
  const cached = driveTargetCache.get(driveId);
  if (cached && cached.expiresAt > Date.now()) {
    try {
      const headers: Record<string, string> = {};
      if (rangeHeader) headers["Range"] = rangeHeader;
      if (cached.cookieHeader) headers["Cookie"] = cached.cookieHeader;
      const { res } = await fetchWithSafeRedirects(cached.url, headers, isAllowedGoogleRedirect);
      const ct = (res.headers.get("content-type") ?? "").toLowerCase();
      if (res.ok && !ct.includes("text/html")) {
        return buildProxyVideoResponse(res, downloadFileName);
      }
    } catch {
      driveTargetCache.delete(driveId);
    }
  }

  const initialUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`;
  const headers: Record<string, string> = {};
  if (rangeHeader) headers["Range"] = rangeHeader;

  let attempt = await fetchWithSafeRedirects(initialUrl, headers, isAllowedGoogleRedirect);
  let ct = (attempt.res.headers.get("content-type") ?? "").toLowerCase();

  if (attempt.res.ok && ct.includes("text/html")) {
    const html = await attempt.res.text();
    const confirmUrl = extractConfirmUrlFromHtml(html, driveId);
    if (confirmUrl && isAllowedGoogleRedirect(confirmUrl)) {
      const confirmHeaders: Record<string, string> = {};
      if (rangeHeader) confirmHeaders["Range"] = rangeHeader;
      if (attempt.cookieHeader) confirmHeaders["Cookie"] = attempt.cookieHeader;
      attempt = await fetchWithSafeRedirects(confirmUrl, confirmHeaders, isAllowedGoogleRedirect);
      ct = (attempt.res.headers.get("content-type") ?? "").toLowerCase();
    }
  }

  if (!attempt.res.ok || ct.includes("text/html")) {
    return jsonResponse({ error: "drive_stream_unavailable" }, 422);
  }

  driveTargetCache.set(driveId, {
    url: attempt.finalUrl,
    cookieHeader: attempt.cookieHeader,
    expiresAt: Date.now() + DRIVE_CACHE_TTL_MS,
  });

  return buildProxyVideoResponse(attempt.res, downloadFileName);
}

function sanitizeDownloadFileName(raw: string | null, contentType: string): string {
  const extFromMime = contentType.includes("webm")
    ? ".webm"
    : contentType.includes("ogg")
      ? ".ogg"
      : ".mp4";
  const cleaned = (raw ?? "")
    .replace(/[\r\n"/\\?%*:|<>]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (!cleaned) return `goku-streaming-video${extFromMime}`;
  return /\.(mp4|webm|ogg|ogv|m4v|mov)$/i.test(cleaned) ? cleaned : `${cleaned}${extFromMime}`;
}

function buildProxyVideoResponse(upstream: Response, downloadFileName?: string | null): Response {
  const outHeaders = new Headers();
  const rawType = upstream.headers.get("content-type") ?? "video/mp4";
  const contentType = rawType.startsWith("application/octet-stream") ? "video/mp4" : rawType;
  outHeaders.set("Content-Type", contentType);
  outHeaders.set("Accept-Ranges", upstream.headers.get("accept-ranges") ?? "bytes");
  outHeaders.set("Cache-Control", "private, no-store");
  outHeaders.set("X-Content-Type-Options", "nosniff");
  outHeaders.set(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Disposition, Content-Type",
  );

  if (downloadFileName !== undefined && downloadFileName !== null) {
    const safeName = sanitizeDownloadFileName(downloadFileName, contentType);
    const asciiName = safeName.replace(/[^\x20-\x7E]+/g, "_");
    outHeaders.set(
      "Content-Disposition",
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
  }

  const len = upstream.headers.get("content-length");
  if (len) outHeaders.set("Content-Length", len);
  const range = upstream.headers.get("content-range");
  if (range) outHeaders.set("Content-Range", range);

  return new Response(upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });
}

function jsonResponse(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function handleVideoApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);

  if (url.pathname === "/api/playback-ticket") {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    let uid: string;
    try {
      const decoded = await getAdminAuth().verifyIdToken(match[1]);
      uid = decoded.uid;
    } catch {
      return jsonResponse({ error: "Invalid or expired session" }, 401);
    }

    let body: { episodeId?: unknown; url?: unknown };
    try {
      body = (await request.json()) as { episodeId?: unknown; url?: unknown };
    } catch {
      return jsonResponse({ error: "Invalid request body" }, 400);
    }

    const episodeId = typeof body.episodeId === "string" ? body.episodeId.trim() : "";
    const sourceUrl = typeof body.url === "string" ? body.url.trim() : "";
    if (!episodeId || episodeId.length > 128 || !sourceUrl || sourceUrl.length > 2000) {
      return jsonResponse({ error: "Invalid episode or URL" }, 400);
    }

    const validated = validateProxyableSource(sourceUrl);
    if (!validated.ok) {
      return jsonResponse({ error: validated.reason }, 400);
    }

    const exp = Date.now() + TICKET_TTL_MS;
    const ticket = signTicket({
      uid,
      ep: episodeId,
      url: validated.url,
      exp,
    });

    const streamUrl = `/api/video-proxy?ticket=${encodeURIComponent(ticket)}`;
    return jsonResponse(
      {
        streamUrl,
        downloadUrl: `${streamUrl}&download=1`,
        kind: validated.kind,
        expiresAt: exp,
      },
      200,
    );
  }

  if (url.pathname === "/api/video-proxy") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const ticket = url.searchParams.get("ticket") ?? "";
    const payload = verifyTicket(ticket);
    if (!payload) {
      return jsonResponse({ error: "Unauthorized playback ticket" }, 401);
    }

    const validated = validateProxyableSource(payload.url);
    if (!validated.ok) {
      return jsonResponse({ error: "Invalid video source" }, 400);
    }

    const isDownload = url.searchParams.get("download") === "1";
    const downloadFileName = isDownload
      ? (url.searchParams.get("filename") ?? "goku-streaming.mp4")
      : null;
    const rangeHeader = isDownload ? null : request.headers.get("range");
    try {
      if (validated.kind === "drive") {
        return await streamGoogleDrive(validated.driveId, rangeHeader, downloadFileName);
      }

      const headers: Record<string, string> = {};
      if (rangeHeader) headers["Range"] = rangeHeader;
      const { res } = await fetchWithSafeRedirects(validated.url, headers, (candidate) => {
        try {
          const u = new URL(candidate);
          return (
            (u.protocol === "https:" || u.protocol === "http:") &&
            !isPrivateOrBlockedHost(u.hostname)
          );
        } catch {
          return false;
        }
      });
      if (!res.ok) {
        return jsonResponse({ error: "Upstream media unavailable" }, 502);
      }
      return buildProxyVideoResponse(res, downloadFileName);
    } catch {
      return jsonResponse({ error: "Stream unavailable" }, 502);
    }
  }

  return null;
}
