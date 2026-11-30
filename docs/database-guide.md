# Database Guide

## Purpose

TinyStash stores its primary application state in a local SQLite database through Expo SQLite. The database is initialized and migrated in `src/db/database.ts`.

## Core Tables

- `USERS`
  Stores the local user profile and presentation settings such as avatar and currency.
- `CONTAINERS`
  Represents storage locations and nested spaces.
- `CATEGORIES`
  Stores item categories and optional icon references.
- `ITEMS`
  The main item table. Includes price, buy date, status, usage counters, container links, barcode, consumable metadata, and disposal fields.
- `BATCHES`
  Tracks quantity-based inventory batches, especially for consumables.
- `EVENTS`
  Lifecycle event log for item actions and timeline generation.
- `SERVICE_USAGE_RECORDS`
  Stores dated usage entries for service-type items.
- `CORRECTION_RULES`
  Local correction rules used by AI-related parsing and cleanup flows.
- `APP_KV`
  Generic key-value storage for small app settings and one-time migration flags.

## Data Shapes

The item model supports both durable and consumable use cases.

Important item concepts:

- `is_durable`
  Distinguishes durable ownership from quantity-based consumption.
- `item_type`
  Further classification used by newer product flows.
- `status`
  Supports states such as stock, using, wish, disposed, and idle depending on the workflow.
- `barcode`
  Supports lookup and future barcode-pool expansion.
- `quantity_total` and `quantity_remaining`
  Used for consumables and batch-aware inventory behavior.
- `opened_date` and `pao_months`
  Used for opened-product and expiry logic.

## Migration Strategy

This repository currently uses inline runtime migrations rather than an external migration framework.

The migration pattern is:

1. Create tables if they do not exist.
2. Inspect table columns with `PRAGMA table_info(...)`.
3. Add missing columns with `ALTER TABLE`.
4. Backfill derived values when older local data would otherwise be inconsistent.
5. Use `APP_KV` flags for one-time repairs that should not rerun indefinitely.

This is a pragmatic approach for a local-first mobile app, but it increases the importance of careful regression testing when schema changes are introduced.

## Backup And Restore

The current backup contract is version 4 and is defined in `src/domain/backupSnapshot.ts`. It includes service usage records, service start dates, categories, correction rules, the full `APP_KV` collection, and the local user profile in addition to items, containers, events, and batches.

All JSON, ZIP, and cloud restores are validated before deletion starts. The full database replacement runs inside `withExclusiveTransactionAsync`, so a failed restore rolls back instead of leaving a partial database.

## Event And Batch Relationship

The app keeps both event history and current inventory state.

- `ITEMS` stores the current snapshot.
- `EVENTS` stores the user-visible timeline and lifecycle trace.
- `BATCHES` stores consumable quantity history at the batch level.

That split is important because many user-facing insights rely on both current state and historical behavior.

## Future Direction

As the repository matures, the database documentation should expand into:

- a table-by-table field reference
- migration notes by version
- sync-specific remote ID semantics
- conflict-resolution behavior for local and cloud state
