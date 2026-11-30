# Architecture Overview

## Summary

TinyStash is a local-first Expo and React Native application. The app is designed so that core usage works without a network connection. The primary source of truth is a local SQLite database, while optional cloud features are layered on top.

At a high level, the app is organized into:

- UI screens and reusable components
- Navigation and app bootstrap
- Local database and persistence helpers
- Domain services for events, AI parsing, backup, notifications, and sync
- App-wide state orchestration through context

## App Flow

The application starts in `index.ts` and `App.tsx`.

- `index.ts` registers the Expo root component and prepares the splash flow.
- `App.tsx` wraps the app with gesture handling, safe areas, the app data provider, and navigation.
- `src/state/AppDataContext.tsx` is the main orchestration layer for loading the database, refreshing in-memory state, and exposing mutations to screens.

This means screens do not talk directly to SQLite in most cases. They consume app state and actions from the shared provider.

## Navigation

Navigation lives in `src/navigation`.

- `MainNavigator.tsx` defines the bottom-tab shell and stack routes.
- The tab structure covers the main product areas: home, warehouse, insights, and profile.
- Secondary workflows such as manual entry, AI entry, barcode scan, voice entry, timeline, priority focus, and item detail live in the stack layer.

This structure keeps high-frequency browsing separate from modal or task-oriented flows.

## Data Model

The local database facade remains in `src/db/database.ts`, while connection ownership and migrations have moved to `src/data/local/`.

Key tables include:

- `USERS`
- `CONTAINERS`
- `CATEGORIES`
- `ITEMS`
- `BATCHES`
- `EVENTS`
- `CORRECTION_RULES`
- `APP_KV`

The app now uses ordered, repeatable migrations backed by SQLite `PRAGMA user_version`. Each pending migration runs in an exclusive transaction. Column checks remain inside migrations only for compatibility with older installs.

Core lifecycle services use a shared exclusive transaction for the item/batch mutation and its event record. This prevents a successful inventory change from being committed without the corresponding timeline entry.

## State And Mutations

`src/state/AppDataContext.tsx` is the center of runtime state management.

It is responsible for:

- bootstrapping the local database
- loading essential data such as items, containers, categories, settings, and the local user
- loading secondary data such as events and batch summaries
- exposing mutations for screens, including add, update, open, use, move, replenish, and dispose workflows

This keeps screen logic thinner and gives the app a single place to coordinate refresh behavior.

## Service Layer

`src/services` contains domain-specific logic that should not live inside screens.

Important areas:

- `events.ts`
  Item lifecycle actions such as create, open, use, relocate, replenish, and disposal closure.
- `backupZip.ts`
  Export and restore support.
- `notifications/expiry.ts`
  Local reminder scheduling for expiry-related workflows.
- `ai/zhipuVision.ts`
  AI-assisted image parsing using a user-supplied API key.
- `cloud/`
  Optional cloud sync and Supabase-related integration points.

The service layer is where behavior should continue to move as the project grows.

## Testing

Automated tests cover utility behavior, core calculations, backup snapshot validation, migration planning, and inventory selectors under `src/__tests__`.

That keeps the test suite lightweight, but there is still room to expand coverage into:

- lifecycle rollback with a native SQLite test fixture
- complete old-database migration fixtures
- live Supabase RLS isolation
- reminder scheduling logic

## Design Principles

The repository currently reflects a few stable architectural principles:

- local-first by default
- optional cloud instead of cloud-required
- user-supplied credentials for external services
- narrow service modules instead of very large screen-owned logic
- practical migrations for a solo-maintained product in active iteration
