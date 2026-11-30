# Single-device Cloud Backup

## Current Position

TinyStash remains local-first. Supabase is an optional, user-configured destination for manual database snapshots. It is not an automatic or multi-device synchronization system.

## User Flow

1. Save a Supabase Project URL and publishable/legacy anonymous key.
2. Establish an anonymous Auth session.
3. Explicitly upload the current v4 snapshot.
4. Later, preview the latest snapshot counts and timestamp.
5. Confirm a full local restore.

Saving configuration never uploads or restores data. Local mutations do not schedule background cloud work.

## Snapshot Boundary

The v4 snapshot includes items, containers, categories, batches, events, service usage records, correction rules, application key-value settings, and the local user profile. Restore validation runs before any destructive database operation. The database replacement then runs in an exclusive SQLite transaction so failures roll back.

Local image files are not uploaded. A snapshot contains image paths only.

## Supabase Security

- The mobile client must never contain a service-role or secret key.
- `tingstash_snapshots` uses RLS and owner predicates based on `(select auth.uid()) = user_id`.
- Anonymous Auth sessions use the `authenticated` Postgres role.
- SQL-created tables receive explicit Data API grants for `authenticated`; private snapshots are not granted to `anon`.
- The app keeps at most the latest ten snapshots per anonymous user.

## Identity Limitation

An anonymous identity is tied to the locally persisted session. Clearing app data, signing out, or changing devices may make old snapshots inaccessible. This is why the feature is described as single-device cloud backup rather than account-level backup or cross-device sync.

## Related Files

- `src/domain/backupSnapshot.ts`
- `src/services/cloud/autoSync.ts` (legacy filename; now explicit backup operations only)
- `src/services/cloud/supabaseConfig.ts`
- `src/services/cloud/supabaseClient.ts`
- `src/services/cloud/sync.ts`
- workspace-level `supabase/tingstash_v2_1.sql`

## Verification Status

Type checking, unit tests, Expo dependency checks, Web production export, and Android Debug APK build passed on 2026-08-01. A real Supabase project, RLS isolation, and device restore remain manual verification items.
