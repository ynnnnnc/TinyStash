# Testing Guide

## Current Test Surface

TinyStash currently includes a lightweight automated test suite under `src/__tests__`.

The present suite focuses on logic that is both stable and high value to verify:

- search helpers
- duplicate matching logic
- CPU and replenishment calculations
- barcode lookup helpers
- status-related behavior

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
- database migration regressions
- full item lifecycle mutations across services and state
- notification scheduling and expiry behavior
- cloud sync scenarios

These are good candidates for future expansion as the public repository matures.

## Testing Priorities

If a contributor wants to expand tests, the strongest near-term targets are:

- `src/services/events.ts`
- migration behavior in `src/db/database.ts`
- cloud sync edge cases
- reminder and expiry helpers

## Philosophy

The current test strategy is intentionally practical:

- keep the baseline suite fast
- protect core calculation logic first
- expand coverage around data integrity and lifecycle behavior as the architecture stabilizes

