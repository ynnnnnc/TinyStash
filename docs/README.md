# TinyStash Docs

## Purpose

This directory is the document navigation entry for the TinyStash repository.

The root `README.md` explains what the project is and how to run it. This file explains where project documents live, what to read first, and which materials still belong outside the repository.

## Start Here

If you are new to the repository, read in this order:

1. [../README.md](../README.md)
2. [../CONTRIBUTING.md](../CONTRIBUTING.md)
3. [../SECURITY.md](../SECURITY.md)
4. [architecture-overview.md](architecture-overview.md)
5. [database-guide.md](database-guide.md)
6. [cloud-sync.md](cloud-sync.md)
7. [testing.md](testing.md)
8. [codex-open-source-application.md](codex-open-source-application.md)

## Repository Structure

Key areas of the repository:

- `App.tsx`, `index.ts`, `app.json`
  Application bootstrap, root wiring, and Expo app configuration.
- `src/screens`
  Main user-facing screens such as warehouse, insights, item detail, barcode scan, AI entry, and profile.
- `src/components`
  Reusable UI components and interaction building blocks.
- `src/db`
  SQLite schema and database logic.
- `src/services`
  Backup, notifications, AI parsing, event logic, and cloud-related services.
- `src/state`
  App-wide state initialization and context management.
- `src/utils`
  Search, matching, usage, and presentation helpers.
- `src/__tests__`
  Current automated tests.
- `scripts`
  Local helper scripts for development and build support.
- `vendor`
  Bundled third-party runtime assets used by the app.

## Product And Planning References

Some of the most important product and architecture references currently live one level above the repository in the shared workspace.

Recommended external references:

- `../产品小物仓.md`
  Product positioning, lifecycle model, and broader implementation concept.
- `../小物仓-功能完善优先级清单.md`
  Prioritized improvement list with acceptance-oriented notes.
- `../《“小物仓” App 核心代码逻辑结构图》.md`
  Higher-level code and interaction mapping.
- `../云同步与条码众包 V2 方案.md`
  Cloud sync and barcode pool roadmap.
- `../TingStash 数据库实体关系图 (ERD).md`
  Data model reference.

These files are useful for project understanding, but they are not yet normalized as repository-native engineering documents.

## Current Documentation Gaps

The repository would benefit from adding the following documents over time:

- Build and release guide
- Contributor-friendly screen and feature map
- Data export and restore guide

## Maintenance Notes

- Keep the root `README.md` focused on public project introduction and setup.
- Use this `docs/README.md` as the stable document map for contributors.
- Add new repository-local documents here when they are created.
- When a root-workspace planning document becomes stable enough for contributors, promote it into `docs/` with a clearer engineering-focused version.
