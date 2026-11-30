# Testing Guide

## Current Test Surface

TinyStash currently includes a lightweight automated test suite under `src/__tests__`.

The present suite focuses on logic that is both stable and high value to verify:

- search helpers
- duplicate matching logic
- CPU and replenishment calculations
- barcode lookup helpers
- status-related behavior
- versioned backup snapshot validation and reference integrity
- ordered migration planning and future-version rejection
- inventory partition selectors

## How To Run

Run the unit tests:

```bash
npm test
```

Run TypeScript checks:

```bash
npx tsc --noEmit
```

## What Is Not Yet Covered

The current suite does not yet deeply cover:

- navigation flows
- native SQLite migration and rollback fixtures
- full item lifecycle mutations across services and state
- notification scheduling and expiry behavior
- live cloud backup and RLS isolation scenarios

These are good candidates for future expansion as the public repository matures.

## Testing Priorities

If a contributor wants to expand tests, the strongest near-term targets are:

- `src/services/events.ts`
- native migration behavior in `src/data/local/migrations`
- single-device cloud backup retention and RLS edge cases
- reminder and expiry helpers

## Verified Baseline (2026-08-01)

- 9 test suites and 28 tests passed.
- `npm run typecheck` passed.
- `npm run check:deps` reported all Expo dependencies up to date.
- Web production export passed.
- Android Debug APK build passed.
- Real Supabase and physical-device restore tests remain pending.

## Philosophy

The current test strategy is intentionally practical:

- keep the baseline suite fast
- protect core calculation logic first
- expand coverage around data integrity and lifecycle behavior as the architecture stabilizes
