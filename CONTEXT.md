# AuraMusic — System Architecture & Runtime Context

**Repository:** `helloabhishek2004/AuraMusic`  
**Branch:** `master`  
**Version:** `5.0.2` (Android `versionCode 9`)
**Package:** `com.anonymous.AuraMusic`  
**Target Platform:** Android (Android-First, SDK 24 to 36)  
**Last Updated:** December 2026

---

The Android runtime is documented here. See [desktop architecture](desktop/CONTEXT.md) for the independent Rust and Tauri Windows client. Desktop uses signed installer updates, its own SQLite library and its own backup format. Keep desktop release tags separate from the Android latest release.

## 1. Project Overview & Philosophy

AuraMusic is a flagship-grade, serverless Android music player featuring a custom Liquid Glass design system, native AndroidX Media3 (ExoPlayer) playback, direct on-device stream resolution, and local SQLite persistence via AndroidX Room.

### Key Architectural Invariants
1. **Serverless & Local-First:** No intermediate proxy servers or cloud middleman scrapers. Stream resolution, buffering, audio decoding, media sessions, offline caching, and scoped storage backups execute directly on the Android device.
2. **Authoritative Native Playback:** The playback position, buffering states, audio timeline, and active queue are owned strictly by Kotlin/ExoPlayer on the Android OS thread (`AuraPlayer.kt`). The React Native UI acts as a reactive subscriber.
3. **Liquid Glass Design System:** Calm dark pages with real blur only on floating parts (navigation bar, mini player, sheets). Shared components in `src/components/ui`, tokens in `src/design/tokens.ts`, springs in `motion.ts`. Purple marks only what is playing, liked or chosen.
4. **Strict Data Privacy & Minimal Scopes:** Zero analytics telemetry sent to external third parties. Connected services (Google/YouTube) request only minimal read-only scopes (`youtube.readonly`) and enforce complete local data purging upon disconnect.
5. **Deterministic Recommendations:** Mixes and autoplay come from scoring rules over listening history and song radios. No AI model is used.

---

## 2. Tech Stack & Native Environment

* **Framework:** React Native `0.83.6` (React `19.2.0`), Expo SDK `55.0.26`
* **Architecture:** React Native New Architecture (Fabric renderer + Hermes engine enabled)
* **Android Target / Compile SDK:** `36` (Android 16 preview compatible)
* **Android Min SDK:** `24` (Android 7.0 Nougat)
* **Build System:** Gradle `9.0.0`, Android Gradle Plugin `8.12.0`, Kotlin `2.1.20`, KSP `2.1.20-2.0.1`
* **Audio Engine:** AndroidX Media3 `1.9.2` (ExoPlayer, MediaSession, DownloadService)
* **Database:** AndroidX Room 2.7.1 SQLite (`aura_music.db`) with Write-Ahead Logging (WAL)
* **State Management:** Zustand with custom AsyncStorage persistence

---

## 3. Subsystem Architecture & Modules

```
AuraMusic Architecture
├── Presentation Layer (React Native + Expo SDK 55)
│   ├── app/                         # File-based routing (tabs, player, settings, privacy, downloads)
│   ├── src/features/
│   │   ├── connected-libraries/     # YouTube, Spotify, Apple Music sync & OAuth
│   │   ├── download/                # Download queue manager, store, service
│   │   ├── player/                  # Zustand stores, controllers, autoplay radio, queue
│   │   ├── recommendations/         # Taste model, mixes, live songs, Home shelves
│   │   ├── taste-profile/           # Onboarding preferences, priors, catalog
│   │   ├── search/                  # Search engine, intent detection, deduplication
│   │   ├── lyrics/                  # Multi-provider synced LRC lyrics
│   │   └── settings/                # Preferences, local backup UI, storage management
│   ├── src/components/
│   │   ├── PlayerOverlay.tsx        # Player, mini player and lyrics transitions
│   │   ├── home, search, artist, onboarding # Parts of those screens
│   │   └── ui/                      # Page bar, rows, tiles, artwork, press feedback
│   │       └── glass/               # GlassMaterial, GlassCard, LiquidSheet, alerts
│   ├── src/design/                  # tokens.ts and motion.ts
│   ├── src/hooks/
│   │   └── use-screen-layout.ts     # Phone and tablet sizes, page gutters
│   └── src/services/
│       ├── native-core.ts           # TurboModule JNI bridge bindings
│       ├── local-music.service.ts   # Device audio scanning & artwork URI hygiene
│       ├── local-backup.service.ts  # Scoped storage backup/restore coordinator
│       └── restore-validator.service.ts # Post-restore database integrity verification
│
├── Native Android Core (android/app/src/main/java/com/auramusic/core/)
│   ├── playback/                    # AuraPlayer.kt, ExoPlayer audio pipeline
│   ├── stream/                      # Native stream resolution
│   ├── botguard/                    # WebView token support
│   ├── download/                    # Media3 DownloadManager, cache storage, notifications
│   ├── backup/                      # LocalBackupManager.kt (Scoped Storage MediaStore)
│   ├── db/                          # Room Database, DAOs, and Entities
│   └── bridge/                      # React Native TurboModules & EventEmitters
│
└── Storage & System Integration
    ├── Local Scoped Storage         # Documents/AuraMusic/backup.json and previous-backup.json
    ├── Media3 Cache Storage         # SimpleCache with custom CacheKey
    ├── Google Cloud Backup Rules    # data_extraction_rules.xml & backup_rules.xml (no control in Settings)
    └── Google OAuth 2.0 Client      # Read-only YouTube Data API integration
```

---

## 4. Key Subsystems in Detail

### 4.1. Playback & Audio Pipeline
* **Reaching YouTube:** `core/net/AuraHttp.kt` keeps the kind of address Android prefers and alternates IPv6 and IPv4. When Google answers 403 or 429, the request is tried once over the other kind, and that way is kept while it works. Do not force IPv4 first: some Wi-Fi networks have an IPv4 address that Google refuses. In TypeScript, `src/services/youtube-reach.ts` repeats dropped calls, and only a missing network counts as offline (`read-network.ts`).
* **Native Playback:** `AuraPlayer.kt` handles timeline updates, gapless buffering, error handling, audio focus management, and system hardware equalizer delegation. When playing offline or from storage, it checks legacy audio files (`mp3`/`m4a`), verified complete Media3 `downloadCache` entries (`DownloadUtil.isDownloadCompleteAndReadable`), and verified complete `playerCache` entries (`DownloadUtil.isPlayerCachePlayable`, backed by `ChunkingDataSource` `Content-Range` length metadata and `aura_media_cache_meta`) before resolving an online stream URL.
* **Stream Resolution:** Resolves raw streaming media directly in Kotlin via `UnifiedStreamResolver.getInstance(context)` (sharing a single `PoTokenManager` and `InnerTubeStreamResolver`) using `WEB_REMIX` and `ANDROID_VR` payloads with on-device headless BotGuard / PoToken generation via `PoTokenManager.kt`.
* **MediaSession & Playback Resumption:** `AuraMediaSessionService.kt` implements Media3 `MediaLibraryService` exposing lock-screen controls, Bluetooth AVRCP, and playback resumption (`onPlaybackResumption`). All Gemini AI / OS voice-assistant handlers (`AuraSpeechModule.kt`, `shortcuts.xml`, `MEDIA_PLAY_FROM_SEARCH`, `gemini-assistant/`) have been removed.
* **Playback state bridge & Sleep Timer.** `playback.controller.ts` updates shared progress values from native events, advances `confirmedTrack`/`confirmedTrackId`/`confirmedTransitionSeq` and resets `playbackProgress.positionMs` only upon native confirmation (blocking stale `PLAY_STARTED` events), and syncs `useSleepTimerStore` with `AuraPlayer.kt` (`onSleepTimerChanged` + `AppState` foreground reconciliation). `AuraPlayer.kt` owns sleep timer scheduling (`duration` and `end_of_track`), `1500ms` volume fade-out, queue/position preservation for manual resume, SharedPreferences persistence (`aura_sleep_timer`), and optional `AuraDeviceAdminReceiver` (`DevicePolicyManager.lockNow()`) screen-off on expiry. `PlayerOverlay.tsx` holds optimistic seek-lock state during scrubber drags so the progress thumb never snaps back while waiting for ExoPlayer seek confirmation, renders persistent dual-layer card and ambient backdrop stages (`NowPlayingArtworkStage.tsx`) synchronized with swipe gestures without intermediate lavender flash frames, smooths `DownloadButton` progress ring updates, and hosts `SleepTimerSheet.tsx`.

* **Queue (`player.store.ts`):**
  - Songs added by autoplay carry `autoplay: true`. `addToQueue` places a chosen song before them, and choosing one clears the mark.
  - `setQueue` shuffles a new list when shuffle is on, and `originalQueue` keeps its order. `playShuffled` is the entry point for Shuffle buttons.
  - `smart-shuffle.ts` never drops a song. Taste only leans the order.
  - Queue ids stay unique, because native code finds positions by id.
* **Player layout:** `playerLayout()` in `PlayerOverlay.tsx` works out every position from the window size. Tablets on their side get the artwork on the left and controls on the right.

### 4.2. Connected Libraries & Google OAuth Data Compliance
* **Personal / Manual Testing Status:** The Connected Libraries feature (specifically YouTube Music) is a personal/developer testing capability backed by `@react-native-google-signin/google-signin` and native `play-services-auth:21.4.0`.
* **OAuth Registration Requirements:** Successfully testing on physical Android devices requires registering exact APK `applicationId` (`com.anonymous.AuraMusic` or `.phase1` for isolated QA) and the signing keystore SHA-1 fingerprint as an Android OAuth Client ID in Google Cloud Console project `304304144156` (otherwise Google Sign-In rejects with `DEVELOPER_ERROR` code `10`).
* **OAuth Scope & Likes/Playlists Collection:** Uses minimal read-only scope `https://www.googleapis.com/auth/youtube.readonly`. `GoogleAuthService.verifyYouTubeScope` honors granted Sign-In scopes and probes `/videos?myRating=like` when `channels?mine=true` returns `channelNotFound`/`youtubeSignupRequired`. `YouTubeApiService.fetchLikedCollection()` discovers `channels?mine=true` `relatedPlaylists.likes` and falls back to `/videos?myRating=like` (`__yt_my_rating_likes__`) when unavailable or empty, paginates `playlistItems`, validates availability, category, and duration via batched `/videos` lookups, and surfaces **Liked Music** (YouTube’s Music category in either likes feed) and **User Playlists** both in `app/connected_apps.tsx` and inside `YouTubeLibrarySection` in `app/(tabs)/library.tsx` (strictly separated from local `useLikesStore`), and opens any collection in `ConnectedPlaylistView`.
* **Authorized Data Purging:** Upon user disconnect or token revocation, `youtube-data-cleanup.service.ts` immediately deletes all imported playlists, `likedCollection`, cached tracks, tokens, and metadata from the local database.
* **Revocation Signaling:** `google-auth.service.ts` returns `{ success: true, remotelyRevoked: boolean }`, confirming remote revocation via `GoogleSignin.revokeAccess()` and providing fallback links to Google Account Security Settings if remote confirmation fails.
* **Privacy Policy Alignment:** `app/privacy_policy.tsx` accurately documents data retention, user controls, and the remote revocation fallback mechanism.

### 4.3. Offline Scoped Storage Local Backup & Recovery Engine
* **Standalone Uninstallation Persistence:**
  - `LocalBackupManager.kt` reads/writes self-contained, versioned JSON backups to `Documents/AuraMusic/backup.json` using staged MediaStore pending entries (`.staging.json` with `IS_PENDING = 1`, verified before promoting/deleting previous valid backup) on API 29+ and atomic temp-file swap on legacy versions.
  - Sideloaded APKs persist all user state (playlists, likes, history, preferences) across complete app uninstalls without requiring user accounts or third-party servers.
* **Cold-Start Recovery Detection:**
  - Onboarding looks for a backup when it opens and offers to restore it, which skips the rest of setup.
* **Older copy:**
  - `previous-backup.json` moves on about once a day, or at once when a new backup is less than half the size. It is not replaced by one less than half its own size.
  - `openBestBackup()` tries the newest file, then an interrupted write, then the previous one, and skips any whose checksum does not match.
* **Restoring adds:**
  - Newer likes, extra playlist songs, play counts and download records stay. No backup is written while a restore runs.
  - Afterwards history is read again with `initialize({ force: true })` and Home is rebuilt, so nothing needs a restart.
* **Automated Sync & Checksums:**
  - `LocalBackupService` awaits store hydration across Settings, Likes, Playlists, Taste Profile, and Analytics, debounces durable mutations (`6000ms`), serializes exports across auto/manual triggers with a trailing follow-up pass when mutations arrive mid-write, strips token/credential keys defensively, preserves the last valid backup and exposes live last-backup timestamps in `app/(tabs)/settings.tsx`.
  - SHA-256 verification and staged atomic writes prevent corruption during interrupted writes.
* **Android's cloud backup:**
  - Settings no longer has a control for it. The rules, `AuraBackupAgent.kt` and the `googleSyncEnabled` setting (on by default) remain, so Android may still back up the database and settings.

### 4.4. Forensic Download Engine & Native Notifications
* **Media3 Download Pipeline:** `DownloadUtil.kt` shares `UnifiedStreamResolver.getInstance(context)`, deduplicates concurrent stream resolutions per `(trackId, quality)`, bounds Googlevideo range chunks to 1 MB with client `User-Agent` propagation, reuses complete `playerCache` entries cleanly, ensures `AuraDownloadService` starts on restart when persisted `QUEUED`/`RESTARTING` entries exist, and bridges throttled progress (`500ms` with smoothed speed/ETA) and unified state names (`QUEUED`, `WAITING_FOR_WIFI`, `WAITING_FOR_NETWORK`, `DOWNLOADING`, `PAUSED`, `COMPLETED`, `FAILED`, `REMOVING`, `REMOVED`) across JNI.
* **Concurrency & Restart Recovery:** `download-queue-manager.ts` uses coalesced `O(N)` batch enqueue (`enqueueDownloads`), deduplicates `START` calls when native reports `QUEUED`, defers retries while offline, reconciles native state on startup/foreground/reconnect, and unconditionally releases active slots on terminal transitions.
* **Native Android Notifications:** `AuraDownloadService.kt` (`FOREGROUND_SERVICE_DATA_SYNC`) and `DownloadUtil.kt` align notification states (`Downloading`, `Preparing`, `Waiting for Wi-Fi`, `Waiting for network`, `Downloads paused`, `Download completed`, `Download failed`) with `POST_NOTIFICATIONS` / `SecurityException` guards.

The Downloads screen uses FlashList with separate recycling types for skeletons and each tab. Active rows subscribe to their own status and rounded progress, and the summary reads queue status counts. Repeating row and placeholder animations stop on unmount. The detailed Download Queue uses a virtualized SectionList for its collapsible groups. Both screens use the existing download store and native bridge.

### 4.5. Evolving Daily Home Feed, Brand Splash & Unified Motion
* **Opening:** Android's splash shows the logo unlit (white at 18%) on `#000000`, from `splashscreen_logo.png`. `AnimatedSplashReveal.tsx` draws the same logo at the same size (a 186 dp box), so the handover is not visible. The bars then glow and fill from the middle outwards, and the two legs fill from their feet to the tip. It takes about 1.6 seconds. With reduced motion the logo is lit at once and fades. If the logo, its size or the 18% changes, the native images and `assets/images/splash-icon.png` must be redrawn to match.
* **Home (`app/(tabs)/index.tsx`):** Shows `HomeSkeleton.tsx` until the first shelves are ready, then a `FlashList` that starts short and gains shelves as listening grows. Songs, mixes and covers are not repeated.
* **Taste and mixes (`src/features/recommendations/services/`):**
  - `taste-model.ts` scores songs and artists from plays, finishes, likes, playlist adds and skips. A 21-day half-life carries most of the weight, with 240 days for lasting favourites. Quick skips count against a song.
  - `taste-mixes.ts` groups seed songs by how much their radios overlap, then builds each mix without repeats.
  - `taste-engine.service.ts` returns Your Supermix, up to five Daily Mixes, a Discover mix kept for the week, and artist mixes. These carry `built: true`, and their pages show exactly those songs.
  - `live-songs.service.ts` caches song radios for 24 hours. The older generators in `daily-feed-evolution.service.ts` and `home-categories.service.ts` fill in when there is no connection or too little history.
* **Foreground preload.** The recommendation store (`recommendations.store.ts`) computes immediate local categories before refreshing remote mixes and queues stale refresh work for idle time when active, canceling pending idle work on backgrounding.
* **Unified 60 FPS Motion:** `src/design/motion.ts` standardizes spring and ease curves, respects Android reduced-motion settings, and protects against animation jank over blur layers.
* **In-Screen Library Search:** Fast local search in `app/downloads.tsx` and on Liked Songs, filtering on title, artist, and album.
* **Universal Haptics:** Global persisted preference in `settings.store.ts` driving subtle native tactile feedback.

**Live collection resolution.** Album and playlist routes use `live-collection.service.ts` to display an existing playable snapshot while fetching stale content. Pull to refresh bypasses the six-hour freshness window. Invalid or empty responses leave playable cached tracks in place. The native YouTube browse engine follows collection continuations and includes media-type metadata for filtering. Connected YouTube account playlists continue to use their own provider and cache lifecycle.

### 4.6. Display & Rendering Fidelity
* **Page background:** `page-background.tsx` is one still, dark background shared by every page. It has no animation, so it uses no power.
* **Glass:** `GlassMaterial.tsx` blurs on Android 12 and later and uses a solid tint on older versions.
* **Tablets:** `useScreenLayout()` gives the window size and page gutters. Never read `Dimensions` once at launch for something that depends on width. `MainActivity.kt` lets screens of 600 dp or more rotate, and phones stay upright.
* **Display mode on resume.** `MainActivity.kt` chooses the highest refresh rate supported at the current resolution. It updates the window attributes on resume or focus only if the chosen mode or refresh rate differs.
* **Virtualized lists.** FlashList is used for large results and library lists. The detailed download queue uses React Native SectionList.

### 4.7. Autoplay
* `autoplay-radio.ts` runs when the queue is nearly over. It uses the current song's radio plus a smaller share from the two songs before it.
* `autoplay-ranking.ts` scores each song by closeness to the current one, then taste, and picks up to 12: at most three per artist and two per album, with an artist kept three songs apart where possible.
* Songs and artists that keep getting skipped are left out, and recently played songs wait.
* Gemini Nano was studied in 2026 but is not part of the app. See the [engineering ledger](MEMORY.md#34-gemini-nano-on-device-recommendation-architecture-audit).

### 4.8. First-Run Onboarding & Dynamic Music Taste Architecture
* **Flow (`app/onboarding.tsx`):** Hello, about, restore, name, languages, genres, artists, welcome, opening. Every choice can be skipped. Motion lives in `src/components/onboarding/motion.tsx`, and all of it calms down when Reduce Motion is on.
* **Artists:** `useSuggestedArtists` loads live artists for the chosen languages and genres, with the built-in list as a fallback. Search covers the rest. Choosing an artist brings in similar ones beside it (`use-related-artists.ts`).
* **Decoupled Taste Profile Prior Layer (`src/features/taste-profile/`):**
  - Manages `MusicTasteProfile` (version 1) in `taste-profile.store.ts` backed by `AsyncStorage` (`'aura_music_taste_profile'`).
  - Pure cold-start prior layer, strictly separated from organic listening history. Does not inject fake play counts or completion events into Room DB history.
  - Mathematical cold-start prior decay:
    $$\text{decayFactor} = \max\left(0.1, 1.0 - \frac{\text{totalHistoryCount}}{40}\right)$$
  - Until there is enough history, the chosen artists seed the first mixes and the artist shelf on Home.
* **Splash Rehydration Barrier (`StartupOnboardingGate` in `app/_layout.tsx`):**
  - Holds `SplashScreen.preventAutoHideAsync()` until fonts and taste profile rehydrate, completely preventing the "Home screen flash" on fresh installs.
* **Backup-First Entrypoint:**
  - The first screen is only the logo and an arrow. After the introduction, a restore page offers a backup found on the phone, asks for file access if Android needs it, or opens the file picker. Choosing an artist adds similar artists beside it, and Android's notification and music permissions are asked before Home opens.
* **Settings Management & Safe Reset (`app/music_taste.tsx`):**
  - Dedicated screen allowing editing of musical preferences at any time.
  - Safe reset clears the taste profile and redirects to onboarding without deleting local SQLite history, playlists, downloads, or the native install marker.

### 4.9. Web Landing Page Architecture
* **Checked-in source and build root.** `website/`
* **Production Deployment URL:** `https://listenwith-auramusic.vercel.app/`
* **Technology Stack:** Vite, React 19, Tailwind CSS v4, Framer Motion, OGL

---

## 5. Critical Development Guidelines for AI Agents

1. **Do Not Touch Working Audio Code:** Never modify `AuraPlayer.kt`, `UnifiedStreamResolver.kt`, or `AuraMediaSessionService.kt` unless explicitly addressing an audio bug.
2. **Preserve the design:** Use the shared components and tokens. Keep glass to floating parts and purple to what is playing, liked or chosen. No neon, glows or sparkle icons.
3. **Maintain Safe Fallbacks:** Any remote service call must always be wrapped in a deterministic fallback that preserves functionality if offline or unsupported.
4. **Protect Backup Invariants:** Never remove WAL or AsyncStorage files from `plugins/withAuraNative.js` backup rules.
