# Release Checklist

Updated: 2026-08-01

## Automated gates

- [x] `npm test` — 9 suites / 28 tests passed on 2026-08-01.
- [x] `npm run typecheck`
- [x] `npm run check:deps`
- [x] Web production export via `npx expo export --platform web`
- [x] `npm run android:apk`

## Data safety

- [ ] Upgrade a copied legacy database and compare row counts and relations.
- [ ] Export and restore a V4 snapshot containing items, batches, events, service usage records, settings, and media paths.
- [ ] Feed a damaged snapshot to restore and confirm that the original database is unchanged.
- [ ] Delete an item and confirm that its batches, events, and service usage records are removed.

## Core user paths

- [ ] Create, open, use, replenish, move, and dispose inventory; confirm every mutation has a timeline event.
- [ ] Save, reload, and clear a manual-entry draft.
- [ ] Select an item image or icon and confirm the two choices remain mutually exclusive.
- [ ] AI entry: take a photo and select 1–4 images, then edit the recognition result before saving.
- [ ] Voice entry on Android: grant/deny permission, record, cancel, stop, replay, and fall back to manual entry.
- [ ] Voice entry on iOS: grant/deny permission, record, cancel, stop, replay, and fall back to manual entry.
- [ ] Service item: set start date, add/edit/delete usage records, back up, restore, and delete.

## Single-device cloud backup

- [ ] Run `supabase/tingstash_v2_1.sql` in the target Supabase project.
- [ ] Confirm anonymous sign-in creates an authenticated session.
- [ ] Upload more than 10 snapshots and confirm only the latest 10 remain.
- [ ] Confirm one anonymous user cannot select or delete another user's snapshots.
- [ ] Preview a cloud snapshot and explicitly confirm before replacing local data.
- [ ] Disable networking and confirm all local inventory actions still work.

## Platform and release

- [ ] Install the Android debug build on a device and complete the core paths.
- [ ] Verify upgrade installation over a previous build without data loss.
- [ ] Complete iOS device validation in an available macOS/Xcode environment.
- [ ] Record known limitations and release notes; do not mark the build production-ready while any P0 item is unchecked.
