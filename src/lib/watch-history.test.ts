import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatPlaybackTimestamp,
  listContinueWatching,
  removeContinueWatching,
  saveWatchProgress,
  watchHistoryDocId,
} from "./watch-history";

const getDocsMock = vi.fn();
const updateDocMock = vi.fn();
const setDocMock = vi.fn();
const deleteDocMock = vi.fn();

vi.mock("firebase/firestore", async (original) => ({
  ...(await original<typeof import("firebase/firestore")>()),
  collection: vi.fn((_db, name) => ({ path: name })),
  doc: vi.fn((_db, name, id) => ({ path: `${name}/${id}`, id })),
  query: vi.fn((...args) => args),
  where: vi.fn((...args) => args),
  limit: vi.fn((n) => n),
  serverTimestamp: vi.fn(() => "SERVER_TS"),
  getDocs: (...args: unknown[]) => getDocsMock(...args),
  updateDoc: (...args: unknown[]) => updateDocMock(...args),
  setDoc: (...args: unknown[]) => setDocMock(...args),
  deleteDoc: (...args: unknown[]) => deleteDocMock(...args),
}));

vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: { uid: "user-123" },
  },
  OperationType: {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err;
  }),
}));

describe("watch-history Firestore persistence", () => {
  beforeEach(() => {
    getDocsMock.mockReset();
    updateDocMock.mockReset();
    setDocMock.mockReset();
    deleteDocMock.mockReset();
  });

  it("builds deterministic user+anime document IDs and formats playback timestamps", () => {
    expect(watchHistoryDocId("user-1", "anime-9")).toBe("user-1_anime-9");
    expect(formatPlaybackTimestamp(0)).toBe("0:00");
    expect(formatPlaybackTimestamp(75)).toBe("1:15");
    expect(formatPlaybackTimestamp(3725)).toBe("1:02:05");
  });

  it("creates a watch_history document when updating a non-existent entry", async () => {
    updateDocMock.mockRejectedValueOnce({ code: "not-found" });
    setDocMock.mockResolvedValueOnce(undefined);

    await saveWatchProgress({
      anime_id: "anime-1",
      episode_id: "ep-1",
      anime_title: "Dragon Ball Super",
      episode_title: "The Tournament Begins",
      episode_number: 1,
      thumbnail_url: "https://cdn.example.com/dbs.jpg",
      progress_seconds: 124.7,
      duration_seconds: 1420.2,
    });

    expect(updateDocMock).toHaveBeenCalledTimes(1);
    expect(setDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-123_anime-1" }),
      expect.objectContaining({
        user_id: "user-123",
        anime_id: "anime-1",
        episode_id: "ep-1",
        anime_title: "Dragon Ball Super",
        episode_number: 1,
        progress_seconds: 125,
        duration_seconds: 1420,
        created_at: "SERVER_TS",
        updated_at: "SERVER_TS",
      }),
    );
  });

  it("updates an existing watch_history document without overwriting created_at", async () => {
    updateDocMock.mockResolvedValueOnce(undefined);

    await saveWatchProgress({
      anime_id: "anime-2",
      episode_id: "ep-5",
      anime_title: "Black Clover",
      episode_title: "Path to Magic",
      episode_number: 5,
      thumbnail_url: null,
      progress_seconds: 310,
      duration_seconds: 1400,
    });

    expect(updateDocMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-123_anime-2" }),
      expect.objectContaining({
        episode_id: "ep-5",
        progress_seconds: 310,
        updated_at: "SERVER_TS",
      }),
    );
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it("lists and sorts Continue Watching items newest-first and deletes entries cleanly", async () => {
    getDocsMock.mockResolvedValueOnce({
      docs: [
        {
          id: "user-123_a1",
          data: () => ({
            user_id: "user-123",
            anime_id: "a1",
            episode_id: "e1",
            anime_title: "Older Movie",
            episode_title: "Part 1",
            episode_number: 1,
            thumbnail_url: null,
            progress_seconds: 100,
            duration_seconds: 1000,
            updated_at: "2026-11-24T10:00:00.000Z",
          }),
        },
        {
          id: "user-123_a2",
          data: () => ({
            user_id: "user-123",
            anime_id: "a2",
            episode_id: "e2",
            anime_title: "Recent Movie",
            episode_title: "Episode 3",
            episode_number: 3,
            thumbnail_url: null,
            progress_seconds: 420,
            duration_seconds: 1400,
            updated_at: "2026-11-25T12:00:00.000Z",
          }),
        },
      ],
    });

    const items = await listContinueWatching();
    expect(items.map((i) => i.anime_title)).toEqual(["Recent Movie", "Older Movie"]);

    deleteDocMock.mockResolvedValueOnce(undefined);
    await removeContinueWatching("user-123_a2");
    expect(deleteDocMock).toHaveBeenCalledWith(expect.objectContaining({ id: "user-123_a2" }));
  });
});
