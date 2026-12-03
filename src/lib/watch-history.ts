import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  getDocs,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase";

export type WatchHistoryItem = {
  id: string;
  user_id: string;
  anime_id: string;
  episode_id: string;
  anime_title: string;
  episode_title: string;
  episode_number: number;
  thumbnail_url: string | null;
  progress_seconds: number;
  duration_seconds: number;
  updated_at: string;
};

export type SaveWatchProgressInput = {
  anime_id: string;
  episode_id: string;
  anime_title: string;
  episode_title: string;
  episode_number: number;
  thumbnail_url: string | null;
  progress_seconds: number;
  duration_seconds: number;
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === "string") return val;
  if (
    val &&
    typeof val === "object" &&
    "toDate" in val &&
    typeof (val as { toDate: () => Date }).toDate === "function"
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date(0).toISOString();
}

export function watchHistoryDocId(userId: string, animeId: string): string {
  return `${userId}_${animeId}`;
}

function clampSeconds(val: number): number {
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.min(86400, Math.round(val));
}

function mapWatchHistory(id: string, data: Record<string, unknown>): WatchHistoryItem {
  return {
    id,
    user_id: String(data["user_id"] ?? ""),
    anime_id: String(data["anime_id"] ?? ""),
    episode_id: String(data["episode_id"] ?? ""),
    anime_title: String(data["anime_title"] ?? ""),
    episode_title: String(data["episode_title"] ?? ""),
    episode_number: Math.max(1, Math.min(10000, Math.round(Number(data["episode_number"] ?? 1)))),
    thumbnail_url: typeof data["thumbnail_url"] === "string" ? data["thumbnail_url"] : null,
    progress_seconds: clampSeconds(Number(data["progress_seconds"] ?? 0)),
    duration_seconds: clampSeconds(Number(data["duration_seconds"] ?? 0)),
    updated_at: toIsoString(data["updated_at"]),
  };
}

export async function listContinueWatching(): Promise<WatchHistoryItem[]> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return [];

  try {
    const q = query(collection(db, "watch_history"), where("user_id", "==", user.uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapWatchHistory(d.id, d.data()))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 15);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "watch_history");
  }
}

export function subscribeContinueWatching(
  userId: string,
  onData: (items: WatchHistoryItem[]) => void,
): () => void {
  if (!VALID_ID_RE.test(userId)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "watch_history"), where("user_id", "==", userId), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapWatchHistory(d.id, d.data()))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 15);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, "watch_history");
    },
  );
}

export async function saveWatchProgress(input: SaveWatchProgressInput): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return;
  if (
    !VALID_ID_RE.test(user.uid) ||
    !VALID_ID_RE.test(input.anime_id) ||
    !VALID_ID_RE.test(input.episode_id)
  ) {
    return;
  }

  const entryId = watchHistoryDocId(user.uid, input.anime_id);
  const entryRef = doc(db, "watch_history", entryId);

  const animeTitle = input.anime_title.trim().slice(0, 200) || "Untitled";
  const episodeTitle =
    input.episode_title.trim().slice(0, 200) || `Episode ${input.episode_number}`;
  const episodeNumber = Math.max(1, Math.min(10000, Math.round(input.episode_number) || 1));
  const thumbnailUrl = input.thumbnail_url ? input.thumbnail_url.trim().slice(0, 2000) : null;
  const progressSeconds = clampSeconds(input.progress_seconds);
  const durationSeconds = clampSeconds(input.duration_seconds);

  try {
    await updateDoc(entryRef, {
      episode_id: input.episode_id,
      anime_title: animeTitle,
      episode_title: episodeTitle,
      episode_number: episodeNumber,
      thumbnail_url: thumbnailUrl,
      progress_seconds: progressSeconds,
      duration_seconds: durationSeconds,
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    if (code === "not-found") {
      try {
        await setDoc(entryRef, {
          user_id: user.uid,
          anime_id: input.anime_id,
          episode_id: input.episode_id,
          anime_title: animeTitle,
          episode_title: episodeTitle,
          episode_number: episodeNumber,
          thumbnail_url: thumbnailUrl,
          progress_seconds: progressSeconds,
          duration_seconds: durationSeconds,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, `watch_history/${entryId}`);
      }
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `watch_history/${entryId}`);
  }
}

export async function removeContinueWatching(entryId: string): Promise<void> {
  if (!VALID_ID_RE.test(entryId)) return;
  try {
    await deleteDoc(doc(db, "watch_history", entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `watch_history/${entryId}`);
  }
}

export function formatPlaybackTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, "0");
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${ss}`;
  return `${m}:${ss}`;
}
