import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { ADMIN_EMAILS, auth, db, handleFirestoreError, OperationType } from "@/lib/firebase";

export type Anime = {
  id: string;
  title: string;
  description: string;
  thumbnail_url: string | null;
  banner_url: string | null;
  genres: string[];
  status: string;
  release_year: number | null;
  published: boolean;
  featured: boolean;
  created_at: string;
  updated_at: string;
};

export type Episode = {
  id: string;
  anime_id: string;
  episode_number: number;
  title: string;
  video_url: string;
  audio_language: string;
  version: string;
  published: boolean;
  created_at: string;
  updated_at: string;
};

export type AnimeWithEps = Anime & {
  episodes: Pick<Episode, "audio_language" | "version" | "published">[];
};

export const AUDIO_LANGS = ["japanese", "english", "hindi", "telugu"] as const;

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

function mapAnime(id: string, data: Record<string, unknown>): Anime {
  return {
    id,
    title: String(data["title"] ?? ""),
    description: String(data["description"] ?? ""),
    thumbnail_url: typeof data["thumbnail_url"] === "string" ? data["thumbnail_url"] : null,
    banner_url: typeof data["banner_url"] === "string" ? data["banner_url"] : null,
    genres: Array.isArray(data["genres"]) ? data["genres"].map((g) => String(g)) : [],
    status: String(data["status"] ?? "ongoing"),
    release_year: typeof data["release_year"] === "number" ? data["release_year"] : null,
    published: Boolean(data["published"] ?? false),
    featured: Boolean(data["featured"] ?? false),
    created_at: toIsoString(data["created_at"]),
    updated_at: toIsoString(data["updated_at"]),
  };
}

function mapEpisode(id: string, data: Record<string, unknown>, sourceUrl?: string): Episode {
  const legacyUrl = typeof data["video_url"] === "string" ? data["video_url"] : "";
  return {
    id,
    anime_id: String(data["anime_id"] ?? ""),
    episode_number: Number(data["episode_number"] ?? 1),
    title: String(data["title"] ?? ""),
    video_url: sourceUrl ?? legacyUrl,
    audio_language: String(data["audio_language"] ?? "japanese"),
    version: String(data["version"] ?? "sub"),
    published: Boolean(data["published"] ?? false),
    created_at: toIsoString(data["created_at"]),
    updated_at: toIsoString(data["updated_at"]),
  };
}

function isVerifiedAdminEmail(): boolean {
  const user = auth.currentUser;
  return Boolean(user?.emailVerified && user.email && ADMIN_EMAILS.has(user.email.toLowerCase()));
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function fetchEpisodeSourceUrl(episodeId: string): Promise<string | undefined> {
  if (!auth.currentUser) return undefined;
  try {
    const sourceSnap = await getDoc(doc(db, "episode_sources", episodeId));
    if (sourceSnap.exists()) {
      const val = sourceSnap.data()["video_url"];
      return typeof val === "string" ? val : undefined;
    }
    return undefined;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `episode_sources/${episodeId}`);
  }
}

export async function listAnime(): Promise<AnimeWithEps[]> {
  await auth.authStateReady();
  const canListAll = isVerifiedAdminEmail();

  let animeSnap;
  try {
    const animeQ = canListAll
      ? collection(db, "anime")
      : query(collection(db, "anime"), where("published", "==", true));
    animeSnap = await getDocs(animeQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "anime");
  }

  let episodesSnap;
  try {
    const epsQ = canListAll
      ? collection(db, "episodes")
      : query(collection(db, "episodes"), where("published", "==", true));
    episodesSnap = await getDocs(epsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "episodes");
  }

  const epsByAnime = new Map<string, Pick<Episode, "audio_language" | "version" | "published">[]>();
  for (const d of episodesSnap.docs) {
    const ep = mapEpisode(d.id, d.data());
    const list = epsByAnime.get(ep.anime_id) ?? [];
    list.push({
      audio_language: ep.audio_language,
      version: ep.version,
      published: ep.published,
    });
    epsByAnime.set(ep.anime_id, list);
  }

  const items: AnimeWithEps[] = animeSnap.docs.map((d) => {
    const a = mapAnime(d.id, d.data());
    return { ...a, episodes: epsByAnime.get(a.id) ?? [] };
  });

  items.sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });

  return items;
}

export async function getAnimeWithEpisodes(
  id: string,
): Promise<(Anime & { episodes: Episode[] }) | null> {
  await auth.authStateReady();
  const canListAll = isVerifiedAdminEmail();

  let animeDoc;
  try {
    animeDoc = await getDoc(doc(db, "anime", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `anime/${id}`);
  }
  if (!animeDoc.exists()) return null;

  let epsSnap;
  try {
    const epsQ = canListAll
      ? query(collection(db, "episodes"), where("anime_id", "==", id))
      : query(
          collection(db, "episodes"),
          where("anime_id", "==", id),
          where("published", "==", true),
        );
    epsSnap = await getDocs(epsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "episodes");
  }

  // Public anime detail metadata never includes private video_url.
  const episodes = epsSnap.docs
    .map((d) => mapEpisode(d.id, d.data(), ""))
    .sort((a, b) => a.episode_number - b.episode_number);

  return { ...mapAnime(animeDoc.id, animeDoc.data()), episodes };
}

export async function getFirstPublishedEpisodeId(animeId: string): Promise<string | null> {
  await auth.authStateReady();
  try {
    const epsSnap = await getDocs(
      query(
        collection(db, "episodes"),
        where("anime_id", "==", animeId),
        where("published", "==", true),
      ),
    );
    const sorted = epsSnap.docs
      .map((d) => mapEpisode(d.id, d.data(), ""))
      .sort((a, b) => a.episode_number - b.episode_number);
    return sorted[0]?.id ?? null;
  } catch {
    return null;
  }
}

export async function getEpisodeWithAnime(episodeId: string): Promise<{
  ep: Episode & { anime: Anime };
  siblings: Pick<Episode, "id" | "episode_number" | "title">[];
} | null> {
  await auth.authStateReady();
  if (!auth.currentUser) {
    return null;
  }

  let epDoc;
  try {
    epDoc = await getDoc(doc(db, "episodes", episodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `episodes/${episodeId}`);
  }
  if (!epDoc.exists()) return null;

  const epData = epDoc.data();
  const sourceUrl = await fetchEpisodeSourceUrl(episodeId);
  const ep = mapEpisode(epDoc.id, epData, sourceUrl);

  let animeDoc;
  try {
    animeDoc = await getDoc(doc(db, "anime", ep.anime_id));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `anime/${ep.anime_id}`);
  }
  if (!animeDoc.exists()) return null;

  const anime = mapAnime(animeDoc.id, animeDoc.data());

  let siblingsSnap;
  try {
    siblingsSnap = await getDocs(
      query(
        collection(db, "episodes"),
        where("anime_id", "==", ep.anime_id),
        where("published", "==", true),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "episodes");
  }

  const siblings = siblingsSnap.docs
    .map((d) => mapEpisode(d.id, d.data(), ""))
    .filter((s) => s.audio_language === ep.audio_language && s.version === ep.version)
    .sort((a, b) => a.episode_number - b.episode_number)
    .map((s) => ({ id: s.id, episode_number: s.episode_number, title: s.title }));

  return { ep: { ...ep, anime }, siblings };
}

export type AnimeInput = {
  title: string;
  description: string;
  thumbnail_url: string | null;
  banner_url: string | null;
  genres: string[];
  status: string;
  release_year: number | null;
  published: boolean;
  featured: boolean;
};

export async function saveAnimeDoc(id: string | undefined, input: AnimeInput): Promise<void> {
  const payload = {
    title: input.title.trim().slice(0, 200),
    description: input.description.trim().slice(0, 5000),
    thumbnail_url: input.thumbnail_url ? input.thumbnail_url.trim().slice(0, 2000) : null,
    banner_url: input.banner_url ? input.banner_url.trim().slice(0, 2000) : null,
    genres: input.genres
      .map((g) => g.trim())
      .filter(Boolean)
      .slice(0, 20),
    status: ["ongoing", "completed", "upcoming"].includes(input.status) ? input.status : "ongoing",
    release_year:
      input.release_year !== null && Number.isInteger(input.release_year)
        ? input.release_year
        : null,
    published: Boolean(input.published),
    featured: Boolean(input.featured),
    updated_at: serverTimestamp(),
  };

  if (id) {
    try {
      await updateDoc(doc(db, "anime", id), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `anime/${id}`);
    }
  } else {
    const newId = generateId();
    try {
      await setDoc(doc(db, "anime", newId), {
        ...payload,
        created_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `anime/${newId}`);
    }
  }
}

export async function toggleAnimeField(a: Anime, field: "published" | "featured"): Promise<void> {
  try {
    await updateDoc(doc(db, "anime", a.id), {
      [field]: !a[field],
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `anime/${a.id}`);
  }
}

export async function deleteAnimeDoc(animeId: string): Promise<void> {
  let epsSnap;
  try {
    epsSnap = await getDocs(query(collection(db, "episodes"), where("anime_id", "==", animeId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "episodes");
  }

  try {
    const batch = writeBatch(db);
    for (const d of epsSnap.docs) {
      batch.delete(doc(db, "episode_sources", d.id));
      batch.delete(d.ref);
    }
    batch.delete(doc(db, "anime", animeId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `anime/${animeId}`);
  }
}

export async function listAnimeEpisodes(
  animeId: string,
  options?: { includeSources?: boolean },
): Promise<Episode[]> {
  await auth.authStateReady();
  const canListAll = isVerifiedAdminEmail();
  let snap;
  try {
    const q = canListAll
      ? query(collection(db, "episodes"), where("anime_id", "==", animeId))
      : query(
          collection(db, "episodes"),
          where("anime_id", "==", animeId),
          where("published", "==", true),
        );
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "episodes");
  }

  const includeSources = Boolean(options?.includeSources && auth.currentUser);
  const episodes = await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data();
      let sourceUrl: string | undefined = includeSources ? undefined : "";
      if (includeSources) {
        sourceUrl = await fetchEpisodeSourceUrl(d.id);
        const legacyUrl = typeof data["video_url"] === "string" ? data["video_url"] : "";
        // Automatically migrate legacy video_url off public /episodes into /episode_sources when admin views
        if (legacyUrl && canListAll) {
          if (!sourceUrl) {
            await setDoc(doc(db, "episode_sources", d.id), {
              episode_id: d.id,
              anime_id: String(data["anime_id"] ?? animeId),
              video_url: legacyUrl.trim().slice(0, 2000),
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
            sourceUrl = legacyUrl;
          }
          await updateDoc(doc(db, "episodes", d.id), {
            video_url: deleteField(),
            updated_at: serverTimestamp(),
          });
        }
      }
      return mapEpisode(d.id, data, sourceUrl);
    }),
  );

  return episodes.sort((a, b) => a.episode_number - b.episode_number);
}

export type EpisodeInput = {
  anime_id: string;
  episode_number: number;
  title: string;
  video_url: string;
  audio_language: string;
  version: string;
  published: boolean;
};

export async function saveEpisodeDoc(id: string | undefined, input: EpisodeInput): Promise<void> {
  const existing = await listAnimeEpisodes(input.anime_id);
  const dup = existing.some(
    (e) =>
      e.id !== id &&
      e.episode_number === input.episode_number &&
      e.audio_language === input.audio_language &&
      e.version === input.version,
  );
  if (dup) {
    throw new Error("That episode number already exists for this language/version");
  }

  const cleanVideoUrl = input.video_url.trim().slice(0, 2000);

  if (id) {
    try {
      await updateDoc(doc(db, "episodes", id), {
        episode_number: input.episode_number,
        title: input.title.trim().slice(0, 200),
        video_url: deleteField(),
        audio_language: input.audio_language,
        version: input.version,
        published: Boolean(input.published),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `episodes/${id}`);
    }

    try {
      const sourceRef = doc(db, "episode_sources", id);
      const sourceSnap = await getDoc(sourceRef);
      if (sourceSnap.exists()) {
        await updateDoc(sourceRef, {
          video_url: cleanVideoUrl,
          updated_at: serverTimestamp(),
        });
      } else {
        await setDoc(sourceRef, {
          episode_id: id,
          anime_id: input.anime_id,
          video_url: cleanVideoUrl,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `episode_sources/${id}`);
    }
  } else {
    const newId = generateId();
    try {
      await setDoc(doc(db, "episodes", newId), {
        anime_id: input.anime_id,
        episode_number: input.episode_number,
        title: input.title.trim().slice(0, 200),
        audio_language: input.audio_language,
        version: input.version,
        published: Boolean(input.published),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `episodes/${newId}`);
    }

    try {
      await setDoc(doc(db, "episode_sources", newId), {
        episode_id: newId,
        anime_id: input.anime_id,
        video_url: cleanVideoUrl,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `episode_sources/${newId}`);
    }
  }
}

export async function toggleEpisodePublished(ep: Episode): Promise<void> {
  try {
    const sourceRef = doc(db, "episode_sources", ep.id);
    const sourceSnap = await getDoc(sourceRef);
    if (!sourceSnap.exists() && ep.video_url) {
      await setDoc(sourceRef, {
        episode_id: ep.id,
        anime_id: ep.anime_id,
        video_url: ep.video_url.trim().slice(0, 2000),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, "episodes", ep.id), {
      published: !ep.published,
      video_url: deleteField(),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `episodes/${ep.id}`);
  }
}

export async function deleteEpisodeDoc(episodeId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "episode_sources", episodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `episode_sources/${episodeId}`);
  }
  try {
    await deleteDoc(doc(db, "episodes", episodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `episodes/${episodeId}`);
  }
}

/** Versions that really exist (from published episodes) — never claimed otherwise. */
export function availableVersions(a: AnimeWithEps) {
  const set = new Map<string, { audio: string; version: string }>();
  for (const e of a.episodes ?? []) {
    if (!e.published) continue;
    set.set(`${e.audio_language}-${e.version}`, {
      audio: e.audio_language,
      version: e.version,
    });
  }
  return [...set.values()];
}
