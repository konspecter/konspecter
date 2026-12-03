# Clients

All clients share one React UI (`apps/web`). Platform wrappers add native integration only
where a platform needs it.

## Web / PWA

The web app is an installable Progressive Web App (`vite-plugin-pwa`, Workbox, MIT).

- **Installability:** `manifest.webmanifest` (name, standalone display, theme colours, 192 px,
  512 px and maskable icons), an Apple touch icon, and a service worker.
- **Offline shell:** the service worker precaches the whole build: HTML, CSS, every
  JavaScript chunk including the lazily loaded reader, editors and CodeMirror language
  grammars, and the icons. About 2.8 MB uncompressed, downloaded in the background after the
  first visit. Navigations fall back to `index.html`, so every route opens offline.
- **Offline data:** notes, indexes, reading positions and settings live in IndexedDB. Nothing
  needs the network. After the first note is created the app asks for **persistent storage**
  (`navigator.storage.persist()`), so the browser does not evict notes under storage
  pressure. Settings → Offline storage shows the status and can ask again. Some browsers grant
  this silently, and Firefox asks the user.
- **Cache strategy:**

  | What                       | Strategy                                     | Why                                  |
  | -------------------------- | -------------------------------------------- | ------------------------------------ |
  | App build (all assets)     | precache, versioned by content hash          | exact, atomic updates; works offline |
  | Page navigations           | `index.html` from precache                   | SPA routes offline                   |
  | Images referenced by notes | stale-while-revalidate, 300 entries, 90 days | last copy offline, refreshed online  |
  | Note data                  | IndexedDB, not the HTTP cache                | local-first source of truth          |

  Old precaches are cleaned up on activation.

- **Updates:** a new service worker waits. The app shows "A new version is available" with
  _Reload_ and a close button (×), on one muted line under the top bar (the text is cut short
  on a narrow screen, never wrapped). It never reloads by itself, because that could interrupt an
  edit.
- **Hosting:** `apps/web/Dockerfile` builds an image that serves the app on `:8080`
  (`apps/web/Caddyfile`), with the server's public URL as the suggested sync server. In
  `deploy/` it is the `web` service, and Caddy in front serves it on its own address
  (`KONSPECTER_APP_ADDRESS`), apart from the site's origin. Hashed assets are cached for good,
  everything else is revalidated on each load. See [ADR-018](decisions/ADR-018-web-app-origin.md).
- The PWA does not pretend to be a filesystem app. The desktop client keeps every conspect
  as a `.md` file in a folder ([File Mode](filesystem-mode.md)).

Background synchronization arrives with the sync engine (server phases).

## Desktop (Tauri)

`apps/desktop` wraps the same web build in a native window ([ADR-007](decisions/ADR-007-tauri.md)).

```text
apps/desktop/
├── package.json            scripts: dev (tauri dev), bundle (tauri build)
└── src-tauri/
    ├── tauri.conf.json     window, CSP, bundle targets (.app, .dmg), identifier
    ├── capabilities/       per-window permissions (core:default only)
    ├── src/lib.rs          native commands (app_info) and the app builder
    ├── deny.toml           Rust dependency license policy (cargo-deny)
    └── icons/              generated from apps/web/public/icon-512.png
```

- **Development:** `pnpm --filter @konspecter/desktop dev` runs the web dev server and opens
  it in the desktop window with hot reload.
- **Packaging:** `pnpm --filter @konspecter/desktop bundle` builds the web app and a release
  binary (LTO, stripped), then bundles `Konspecter.app` and a `.dmg` under
  `src-tauri/target/release/bundle/`. Signing and notarization are configured through CI secrets ([release](../release.md)).
- **Native boundary:** `apps/web/src/infrastructure/desktop/desktop.ts`. `isDesktop()` detects
  the shell, and typed wrappers call Rust commands with validated results. Today there is one
  command, `app_info`, which Settings → About shows. File Mode adds folder access and the
  file watcher here. `open_url` opens the site's approval page in the system browser for
  _Sign in with browser_ (http and https addresses only), and `credential_*` keep the sync
  token in the OS keychain.
- **Log file:** `log_error` (`src-tauri/src/log.rs`) appends the errors the interface hides
  ([UI: errors](ui.md#errors)) to `konspecter.log` in the platform's log directory (macOS:
  `~/Library/Logs/app.konspecter.desktop/`, shown by Console.app). Not next to the binary:
  on macOS that is inside the signed app bundle. At 1 MB the file becomes `konspecter.log.old`;
  an entry is cut at 16 KB.
- **New versions:** 10 seconds after start, then once a day while the window is open, the app
  asks GitHub for the latest release (`api.github.com/repos/konspecter/konspecter/releases/latest`;
  drafts and pre-releases are never the latest), in `infrastructure/desktop/releases.ts`. A
  newer version (semantic versioning: `0.9.0` comes after `0.9.0-rc.1`) shows the update
  banner, "Konspecter 0.9.0 is available." with _Download_, and × to close it. _Download_ (in
  the banner and in Settings → _Check now_) opens this computer's installer in the browser: the
  release's file without a version in its name (`Konspecter-macos-arm64.dmg`, `-macos-x64.dmg`,
  `-windows-x64-setup.exe`, `-linux-x64.AppImage`), chosen by the system and the processor
  `app_info` reports. A computer with no installer of its own, or a release without the file,
  gets the release's page. Each version is announced once
  per run; a failed check (offline, rate limit) waits for the next. It installs nothing itself:
  there is no Tauri updater. Settings → App → New versions → _Don't check_ turns it off, and
  _Check now_ below it checks once even then ([settings](settings.md)).
- **Differences from the PWA:** no service worker (the bundle contains the files); the update
  banner announces releases instead. Settings shows _About_ instead of the storage-persistence
  section.
- **Requirements:** Rust (rustup) and Xcode Command Line Tools on macOS. WebKitGTK and friends
  on Linux (see the CI job).

## Mobile (Capacitor, Android)

`apps/mobile` runs the same web build in Android's web view ([ADR-008](decisions/ADR-008-capacitor.md)).

```text
apps/mobile/
├── capacitor.config.json   appId app.konspecter.mobile, webDir ../web/dist, https scheme
├── package.json            sync (build web + cap sync), android:debug, android:open
└── android/                generated Android project (Gradle; compile/target SDK 36, min 24)
```

- **Everything is shared:** UI, domain rules, IndexedDB storage, search, tags, reading
  positions, settings, and sync with conflict handling. The only mobile-specific code is
  `infrastructure/mobile/mobile.ts`, which detects the native shell to skip the service worker
  and takes over the back button.
- **Back button:** without a listener, Android's back (button or gesture) closes the activity
  from any page. `nativeBackButton` listens to Capacitor's App plugin (`@capacitor/app`, loaded
  only in the mobile app) and hands each press to the layout (`goBack` in `Layout.tsx`): it
  closes a dialog, the island's search or the full-screen sidebar, else goes back as a swipe
  does (past Settings, to the list when nothing is further back, in place of the page left).
  On the list with nowhere further back the layout does nothing, and the app goes to the
  background (`minimizeApp`), as back does on an Android app's first screen.
- **Sync:** the app's origin is `https://localhost`, so the server needs
  `KONSPECTER_ALLOWED_ORIGINS=https://localhost` (plus the web origin). Cleartext HTTP is not
  allowed, so use an `https://` server URL.
  _Sign in with browser_ opens the site's approval page in the system browser (Capacitor
  hands `window.open` to it); unlocking with the passphrase runs in the app's WebView
  (WebCrypto). _Scan QR code_ uses the camera through the WebView (`getUserMedia`; the
  manifest declares `CAMERA`, not required to install), which Android asks for on first use.
- **Layout:** the viewport uses `viewport-fit=cover`, and the page keeps clear of notches and
  rounded corners with `env(safe-area-inset-*)`.
- **Building:** `pnpm --filter @konspecter/mobile android:debug` produces
  `android/app/build/outputs/apk/debug/app-debug.apk`. It needs JDK 21 (`brew install
openjdk@21`) and the Android SDK (`ANDROID_HOME`). CI builds the debug APK on every push and
  uploads it as an artifact. A release builds `android:release` instead, signed with the
  release key from `KONSPECTER_ANDROID_KEYSTORE` (see `docs/release.md`).
- **iOS** is not set up (decision pending). `npx cap add ios` would add it with the same web
  build.
