# Security Specification

## 1. Data Invariants
1. Only verified admins (`mohdahadkhan76@gmail.com`, `towheedbegum136@gmail.com`, or users listed in `/admins/{uid}`) can create, update, or delete `/anime`, `/episodes`, `/episode_sources`, or `/site_settings`.
2. Non-admin users (including unauthenticated visitors) can only read `published == true` metadata documents in `/anime` and `/episodes`, and cannot list or read unpublished drafts.
3. Private `video_url` playback sources live in `/episode_sources/{episodeId}` and are strictly isolated from unauthenticated visitors: only signed-in users (`request.auth != null`) may `get` a source whose parent `/episodes/{episodeId}` is `published == true` (or admins). `allow list` on `/episode_sources` is completely disabled (`false`).
4. Every `/episodes/{episodeId}` must reference an existing parent `/anime/{animeId}` on creation (`exists(...)`), and every `/episode_sources/{episodeId}` must reference existing `/episodes/{episodeId}` and `/anime/{animeId}`.
5. `created_at` is immutable on updates and must equal `request.time` on creation; `updated_at` must equal `request.time` on creation and updates.
6. Client SDKs cannot write to `/admins/{userId}` (preventing self-assigned admin privilege escalation).
7. All document IDs (`animeId`, `episodeId`, `settingId`, `userId`, `entryId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
8. All strings and arrays have strict `.size()` bounds and enum constraints (`status`, `audio_language`, `version`).
9. `/watch_history/{entryId}` is strictly private to the owning signed-in user (`user_id == request.auth.uid`), keyed deterministically as `{uid}_{anime_id}`, validates parent `/anime` and `/episodes` existence, enforces immutable `user_id`/`anime_id`/`created_at`, and restricts updates to playback snapshot fields.

## 2. Dirty Dozen Attack Payloads
1. Unauthenticated user attempts to read `/episode_sources/ep1` -> PERMISSION_DENIED.
2. Unauthenticated or normal user attempts to list `/episode_sources` -> PERMISSION_DENIED.
3. Signed-in regular user attempts to read `/episode_sources/draftEp1` where parent `/episodes/draftEp1` has `published: false` -> PERMISSION_DENIED.
4. Regular signed-in user attempts to create an `/anime/test2` or `/episode_sources/ep1` document -> PERMISSION_DENIED.
5. Unverified email matching admin (`email_verified == false`) attempts to write `/anime/test3` -> PERMISSION_DENIED.
6. Regular user attempts to write `/admins/{uid}` to escalate privileges -> PERMISSION_DENIED.
7. Regular user attempts to read an unpublished `/anime/draft1` (`published: false`) -> PERMISSION_DENIED.
8. Regular user attempts to list `/anime` without `published == true` filter -> PERMISSION_DENIED.
9. Admin attempts to create `/episodes/ep9` with `video_url` on the public `/episodes` collection -> PERMISSION_DENIED.
10. Admin attempts to create `/anime/test10` with an extra shadow field `isHack: true` -> PERMISSION_DENIED.
11. Admin attempts to update `/episode_sources/ep11` modifying immutable `episode_id` or `created_at` -> PERMISSION_DENIED.
12. Admin attempts to create `/anime/bad_id$$$` with invalid path characters or oversized string -> PERMISSION_DENIED.
13. Signed-in user attempts to list or read another user's `/watch_history` entry (`user_id != request.auth.uid`) -> PERMISSION_DENIED.
14. Signed-in user attempts to spoof `user_id` or mutate immutable `anime_id`/`created_at` on `/watch_history/{entryId}` -> PERMISSION_DENIED.
