# Cloud Sync Notes

## Current Position

TinyStash is local-first. Cloud capabilities are optional and should not be required for core app usage.

The current repository already includes the foundation for user-configured Supabase integration under `src/services/cloud` and a Supabase SQL artifact under the workspace-level `supabase` directory.

## Configuration Model

The app does not ship with built-in production cloud credentials.

Instead:

- users provide their own Supabase project URL
- users provide their own anonymous key
- credentials are stored locally with `expo-secure-store`

This keeps the repository safer for open-source distribution and avoids committing shared secrets.

## Intended Responsibilities

The cloud layer is intended to support:

- optional backup and restore beyond the local device
- future multi-device sync
- barcode-pool and shared lookup capabilities
- controlled expansion of collaboration-oriented data

## Safety Boundaries

The sync layer should preserve these boundaries:

- the app must remain usable when offline
- local data should remain the primary operational state
- no service-role credentials should be committed to the repository
- image uploads and personal inventory details should remain opt-in and minimal

## Related Files

- `src/services/cloud/supabaseConfig.ts`
- `src/services/cloud/supabaseClient.ts`
- `src/services/cloud/sync.ts`
- workspace-level `supabase/`
- workspace-level `云同步与条码众包 V2 方案.md`

## Next Documentation Steps

The repository would benefit from a later follow-up document covering:

- exact Supabase schema expectations
- current sync scope versus planned sync scope
- conflict handling
- failure modes and recovery behavior

