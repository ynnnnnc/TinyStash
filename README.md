# TinyStash / 小物仓

TinyStash is a local-first personal inventory app for keeping track of household items, purchases, usage, expiry dates, and storage locations. It is built with Expo, React Native, TypeScript, and SQLite.

小物仓是一款本地优先的个人物品管理应用，用来记录家庭物品、购买信息、使用状态、保质期和存放位置。

## Highlights

- Local-first SQLite storage; core features work without an account.
- Inventory, wish list, spaces, timelines, reminders, and usage insights.
- Barcode scanning, photo-assisted entry, backup, and restore.
- Optional user-configured Supabase snapshot backup and AI image parsing.
- User credentials are stored through the device secure store and are not committed to this repository.
- Chinese-first interface with an architecture suitable for future localization.

## Project Status

TinyStash is under active early-stage development. Interfaces and data migrations may change before the first stable release. Issues, testing reports, documentation improvements, and focused pull requests are welcome.

## Getting Started

Requirements:

- Node.js 20 or later
- npm
- Android Studio for native Android builds, or an Expo-compatible development environment

```bash
npm install
npm start
```

Run the automated tests:

```bash
npm test
```

Run the web target:

```bash
npm run web
```

## Optional Services

The app can be used without cloud or AI credentials. Users may enter their own Supabase project URL and publishable or legacy anonymous key for manual snapshot backup, and their own Zhipu AI key for image parsing. Configuration values are stored through platform-specific local storage.

Cloud backup is manually triggered and scoped to the current anonymous session. It does not automatically synchronize edits or merge data across devices, and local image files are not uploaded in the current version.

Never commit production secrets, service-role keys, signing keys, or personal data.

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Security concerns should follow [SECURITY.md](SECURITY.md).

## License

TinyStash is available under the [MIT License](LICENSE).
