# AuraMusic — Engineering Memory & Forensic Change Ledger

**Repository:** `helloabhishek2004/AuraMusic`  
**Branch:** `master`  
**Version:** `5.0.2` (Android `versionCode 9`)  
**Package:** `com.anonymous.AuraMusic`  
**Last Updated:** December 2026

---

**1 January 2027.** Windows 1.0.0 is released, with its source in [desktop](desktop/README.md). Its [change history](desktop/CHANGELOG.md) covers playback, search, downloads and interface changes. The Android version and update channel are unchanged.

## 1. Architectural Memory & Invariants

This file preserves cross-session memory, verified forensic findings, hardware inspections, and architectural invariants for AuraMusic. AI agents and developers must consult this document before proposing architectural modifications.

### Core Architectural Rules
* **ExoPlayer/Media3 is Authoritative:** Audio decoding, position polling, timeline state, and queue transitions are owned exclusively by `AuraPlayer.kt`. React Native never computes playback timing independently.
* **Stream Resolution is On-Device:** InnerTube client requests and format extractions happen directly in Kotlin via `UnifiedStreamResolver.kt`. No proxy servers or third-party web scrapers.
* **Visual Standard:** Glass on floating parts only, purple only for what is playing, liked or chosen, and no neon, glows or sparkle icons. Use the shared components and tokens.
* **AI Boundary:** The app uses no AI model today. If one is added, it must NEVER directly mutate audio pipelines or database tables. All model outputs must be strictly validated candidate IDs (`TrackID[] -> TrackID[]`), backed by instantaneous deterministic fallbacks.
* **Strict Google OAuth Compliance:** Whenever Google/YouTube integration is touched, maintain strict adherence to Google API Services User Data Policy and YouTube API Services Terms of Service (minimal scope, zero persistent caching beyond 30 days, complete purge on disconnect).

---

## 2. Verified Forensic Inspections & Hardware Findings

### 2.1. Connected Test Device Diagnostics (Verified September 2026)
* **Device Model:** Vivo I2202 (`ro.product.model = V2202`)
* **SoC / Chipset:** Qualcomm Snapdragon 870 5G (`ro.board.platform = kona` / `SM8250-AC`)
* **OS / API:** Android 14 (`ro.build.version.release = 14`, API Level 34)
* **Total System Memory:** ~8 GB (`7,782,288 kB`)
* **AICore Package Inspection:**
  ```text
  $ adb shell dumpsys package com.google.android.aicore
  Unable to find package: com.google.android.aicore
  ```
* **Critical Finding:** `com.google.android.aicore` is **NOT present** on the Vivo I2202 test device. Google AICore is restricted to Google Tensor (Pixel 8+) and flagship SoCs with certified OEM system integrations (e.g. Snapdragon 8 Gen 3+ on Samsung S24+).
* **Engineering Mandate:** Any future Gemini Nano implementation **must** feature a hardware capability check (`checkGenAIAvailability()`) that gracefully falls back to the deterministic recommendation engine, with an optional mock/cloud stub for testing on the Vivo I2202.

---

## 3. Chronological Change Ledger (Recent Sessions)

Entries describe the app as it was at the time. Files and screens they name may since have been replaced. [CONTEXT.md](CONTEXT.md) describes the app now.

### 3.1. Google / YouTube OAuth Compliance & Authorized Data Cleanup
* **Privacy Policy Realignment (`app/privacy_policy.tsx`):**
  - Corrected Section 9 (Data Retention & User Controls) to accurately reflect the two-stage revocation implementation:
    - Attempts remote Google OAuth token revocation via `GoogleSignin.revokeAccess()`.
    - Always clears local Google session credentials.
    - Purges all local Authorized Data (collections, playlists, cached tokens).
    - Sets `remotelyRevoked: false` if network fails or remote revocation cannot be confirmed, and provides fallback links to Google Account Security Settings (`myaccount.google.com/permissions`).
* **YouTube Data Cleanup Service (`src/features/connected-libraries/services/youtube-data-cleanup.service.ts`):**
  - Created standalone service to systematically delete imported YouTube playlists, track metadata, and authorization tokens from local SQLite and Zustand state upon service disconnection.
* **Google Auth Service Update (`src/features/connected-libraries/services/google-auth.service.ts`):**
  - Integrated `youtubeDataCleanupService.cleanupAllYouTubeData()` into the disconnect flow.
  - Returns structured `{ success: true, remotelyRevoked: boolean }` metadata.
* **UI Feedback in Manage Service Modal (`ManageServiceModal.tsx`):**
  - Added visual confirmation of disconnection and clear warning when remote revocation could not be verified, directing users to Google Account Settings.

### 3.2. Google / Android Auto Cloud Backup & Restore System
* **Backup Rules Synchronization (`plugins/withAuraNative.js`):**
  - Updated XML template generators for `data_extraction_rules.xml` (Android 12+) and legacy `backup_rules.xml` (Android <12).
  - Synchronized allowlist to include SQLite WAL journal and AsyncStorage database files:
    - `databases/aura_music.db`
    - `databases/aura_music.db-wal`
    - `databases/aura_music.db-shm`
    - `databases/RKStorage`
    - `databases/RKStorage.db`
    - `databases/AsyncStorage`
    - `databases/AsyncStorage.db`
    - `shared_prefs/aura_player_prefs.xml`
  - Applied allowlist to both Google Cloud Backup and Device-to-Device transfer configs.
* **Restore Integrity Validator (`src/services/restore-validator.service.ts`):**
  - Implemented post-restore validation routine that checks SQLite database file presence, executes PRAGMA integrity checks, verifies table schemas, and issues WAL checkpointing after restore.
* **Settings UI Integration (`app/(tabs)/settings.tsx`):**
  - Added "Fetch Latest Backup" / "Restore from Cloud" button to allow users to manually trigger restoration on demand.
  - Added status indicators for backup/restore state (idle, in-progress, completed, failed).
* **Native Android Notifications:**
  - Integrated foreground notification indicators for Android Backup & Restore progress and status.
* **Fresh Install Detection Lifecycle:**
  - Android OS automatically restores backed-up files from Google Drive prior to first app launch.
  - On first launch, the app detects existing restored DB files, runs `RestoreValidatorService`, performs WAL checkpoints, and re-hydrates user playlists into Zustand.

### 3.3. Display Refresh Rate & Smooth UI Rendering
* **120Hz Maximum Display Mode:**
  - Configured window display mode attributes on Android to request the highest available refresh rate from the display hardware (60Hz -> 120Hz).
  - Ensured smooth 120 FPS animations across Reanimated v4 transitions and FlashList scroll containers.
* **Liquid Atmosphere Background Component (`LiquidAtmosphereBackground.tsx`):**
  - Standardized the signature 3-blob liquid background from the Search page into a high-performance reusable component.
  - Consistently applied across:
    - Home Screen (`app/(tabs)/index.tsx`)
    - Downloads Screen (`app/downloads.tsx`)
    - Connected Apps Screen (`app/connected_apps.tsx`)
    - Download Queue Screen (`app/download-queue.tsx`)
  - Features 100% native driver execution (`useNativeDriver: true`), `AppState` background listener pausing, route visibility matching, and multi-stop depth vignette gradients for contrast and battery efficiency.

### 3.4. Gemini Nano On-Device Recommendation Architecture Audit
* **Audit Artifact:** `AuraMusic_Gemini_Nano_Readiness_Forensic_Audit.md`
* **Forensic Findings:**
  - Evaluated 22 forensic sections covering candidate generation, state stores, Room DB queries, token budgets, latency SLAs, AICore compatibility, and safety boundaries.
  - AuraMusic already implements a clean candidate generation layer (`recommendation-engine.ts` for Home, `autoplay-radio.ts` for Queue) producing 30–60 candidates.
  - Latency SLA during `QUEUE_NEARING_END` provides 3.5 to 7.0 minutes of buffer, making on-device model inference (~300–600ms) completely safe from audio dropouts.
  - Defined strict output JSON schema (`{"ranked_ids": [...]}`) with anti-hallucination validation and deterministic heuristic fallback.
### 3.5. First-Run Onboarding & Dynamic Music Taste System
* **Onboarding & Taste Profile Types (`src/features/taste-profile/types/taste-profile.ts`):**
  - Canonical schema: `MusicTasteProfile` (version 1, `name`, `songLanguages`, `genres`, `favoriteArtists`, `onboardingCompleted`).
  - Artist model: `OnboardingArtist` (`id`, `name`, `artworkUrl`, `source`).
  - Strict separation between declarative user intent and raw behavioral telemetry.
* **Canonical Taste Profile Store (`src/features/taste-profile/store/taste-profile.store.ts`):**
  - Persisted locally via AsyncStorage under `'aura_music_taste_profile'` (allowlisted in `data_extraction_rules.xml`).
  - Provides hydration barrier `ensureTasteProfileHydrated()`, atomic `commitProfile()`, `updateProfile()`, `resetProfile()`, and `markCompletedFromRestore()`.
* **Music Taxonomy Catalog (`src/data/music-taxonomy.ts`):**
  - Curated languages with native script and semantic search tags (Malayalam, Hindi, English, Tamil, Telugu, Punjabi, etc.).
  - Curated genres with gradient stops and search queries (Pop, Hip-Hop, Indie, Synthwave, Lo-Fi, EDM, Acoustic, Classical, R&B, Rock, Bollywood, Devotional).
  - Curated offline artists catalog providing 100% offline functionality.
* **Preference Prior & Candidate Generator (`src/features/taste-profile/services/preference-prior.service.ts`):**
  - Calculates prior affinity scores for selected artists with organic decay (`decayFactor = Math.max(0.1, 1.0 - (historyLength / 40))`).
  - Zero synthetic analytics: no fake play counts, no fake completions, preserving telemetry truthfulness for `calculateRecommendationReadiness`.
  - Builds dynamic discovery carousels (`buildDynamicDiscoverySeeds()`) matching user's taste.
* **First-Run Onboarding UI (`app/onboarding.tsx`):**
  - 5-step flow adhering to "The Sonic Nebula" (Welcome -> Options -> Name -> Languages -> Genres -> Artists -> Creating space animation).
  - Dual options: "Get Started" vs "Look for Backups" (checks native restore, skips onboarding if durable data/profile restored).
  - Integrated debounced YouTube Music artist search via native `AuraYouTube.searchArtists`.
* **Startup Navigation & Splash Hydration Gate (`app/_layout.tsx`):**
  - Implemented `StartupOnboardingGate` holding `SplashScreen.preventAutoHideAsync()` until fonts and taste profile rehydrate.
  - Fresh installs route to `/onboarding` before splash dismisses, eliminating the "Home screen flash".
* **Home Screen Personalization (`app/(tabs)/index.tsx`):**
  - Personalized time-of-day greeting ("Good morning, [Name]").
  - Home discovery carousel (`trendingSeeds`) dynamically tuned to selected languages and genres.
  - Favorite Artists carousel immediately populated on Cold Start from `favoriteArtists`.
* **Settings Taste Profile Editor & Safe Reset (`app/music_taste.tsx` & `app/(tabs)/settings.tsx`):**
  - "Music Taste" row in Settings showing profile summary.
  - Dedicated screen to edit name, languages, genres, and favorite artists at any time.
  - Safe "Reset Taste Profile" action that preserves playlists, downloads, and listening history while routing cleanly to onboarding.
* **Playlist Track Deletion Fix (`app/playlist/[id].tsx`):**
  - Replaced ellipsis 3-dots button with direct `trash-outline` delete icon.
  - Wired track removal across user playlists (`playlist.store`), seed mixes (`recommendations.store`), liked songs (`likes.store`), and active queue. Removed dead action sheet.

### 3.6. Onboarding UI/UX Refinement & Grape Dusk First-Run Experience
* **Grape Dusk Living Sky Atmosphere (`src/components/ui/GrapeDuskAtmosphere.tsx`):**
  - Replaced heavy video decoders with an optimized 77 KB WebP asset (`assets/images/grape_dusk.webp`) layered with 20-second organic scale/drift loops, dual-accent ambient lighting (`#BF5AF2` purple and `#46F5E0` teal), and a multi-stop vignette contrast gradient.
  - 100% native driver execution (`useNativeDriver: true`), `pointerEvents="none"` to never block gestures, and dynamic reduced-motion accessibility support.
* **AuraMusic Vector SVG Logo (`src/components/ui/AuraLogoSvg.tsx`):**
  - Replaced raster approximations with the authentic vector SVG path data from `website/public/aura_logo.svg`, rendering crisp, scalable white branding.
* **9-Screen Apple Music-Grade Onboarding Flow (`app/onboarding.tsx`):**
  - SCREEN 01: AuraMusic Entry (Minimal reveal, fading logo & typography, floating glass continue arrow).
  - SCREEN 02: What AuraMusic Is (Eyebrow, "Music without the noise", 5 progressive staggered feature points).
  - SCREEN 03: Welcome / Wish ("Here's to better listening", celestial `ConstellationParticles` visual, and secondary link to `https://auramusic-jet.vercel.app`).
  - SCREEN 04: Journey Choice (Floating glass action cards: "Get Started" vs "Look for Backups").
  - SCREEN 05: Name (`CurvedNameInput` inspired by React Bits CurvedInput with dynamic focus ring and animated gradient border).
  - SCREEN 06: Song Languages (Floating glass chips with native scripts and active checkmarks).
  - SCREEN 07: Music Genres (Glass cards with gradient glows and icons).
  - SCREEN 08: Favorite Artists (`ArtistAvatarCard` with live InnerTube search, curated suggestions, and floating tray with tap-to-remove).
  - SCREEN 09: Creating Your Space ("Your taste is becoming your Aura..." breathing logo transition).
* **Elimination of Fresh Install Home Screen Flash:**
  - `StartupOnboardingGate` in `app/_layout.tsx` routes fresh installations immediately to `/onboarding` while holding the splash screen.
  - `app/onboarding.tsx` dismisses `SplashScreen.hideAsync()` once the first screen has mounted and painted.
  - `app/(tabs)/index.tsx` includes an airtight guard: if `!onboardingCompleted`, it renders a blank `#131318` view before any section or carousel evaluates, completely eliminating the 1-frame Home flash.
* **Artist Avatars Bug Fix & Fallback System (`src/data/music-taxonomy.ts` & `ArtistAvatarCard.tsx`):**
  - Replaced non-functional placeholder hashes in `CURATED_DISCOVERY_ARTISTS` with 31 verified, high-resolution YouTube/Google CDN thumbnail URLs fetched directly from InnerTube.
  - Created `ArtistAvatarCard` with graceful fallback: valid artwork URL $\to$ cached image $\to$ deterministic initials on gradient with glass rim $\to$ placeholder icon. Zero empty circles or broken images.

### 3.7. Google OAuth Audit, Onboarding Welcome Stroke & v3.0.0 Release Synchronization
* **Google / YouTube Sign-In Forensic Audit (`DEVELOPER_ERROR`):**
  - Conducted forensic audit of `@react-native-google-signin/google-signin` on physical Android device (`com.anonymous.AuraMusic`).
  - Identified root cause of `DEVELOPER_ERROR`: Missing Android OAuth Client ID registration in Google Cloud Console project `304304144156`.
  - Audited release keystore SHA-1: `75:B0:81:48:75:95:EA:EB:8F:B5:86:1D:5D:4B:A7:65:65:61:1B:46`.
  - Audited debug keystore SHA-1: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`.
  - Explicitly documented that YouTube Music connection is an external personal/testing capability requiring matching Google Cloud Console credentials.
* **Welcome Stroke SVG & Dynamic Artist Discovery Loader:**
  - Integrated signature animated "hello" vector stroke (`WelcomeStrokeSvg.tsx`) on the welcome screen.
  - Replaced static loading squares with a streamlined pill-shaped `ArtistDiscoveryLoader.tsx` with dynamic rotating status messages.
  - Fixed keyboard dismissal and viewport positioning in `app/music_taste.tsx`.
* **v3.0.0 Release Metadata & Project Context Synchronization:**
  - Synchronized `package.json`, `app.json`, `android/app/build.gradle`, and `src/features/update/utils/app-version.ts` to `3.0.0`, Android `versionCode 4`.
  - Overhauled `CHANGELOG.md` with complete Keep-A-Changelog entries for `[3.0.0] - 2026-09-29` and `[2.0.0] - 2026-09-20`.
  - Rewrote `RELEASE_NOTES.md` for official `v3.0.0` release.
  - Aligned `README.md`, `CONTEXT.md`, `MEMORY.md`, `SECURITY.md`, `CONTRIBUTING.md`, and `.github/ISSUE_TEMPLATE/*`.
  - Documented web landing page deployment: `website_vite_backup` canonical source, `website` deployment mirror (`https://listenwith-auramusic.vercel.app/`).

### 3.8. Forensic Download Remediation, Scoped Storage Backup & v3.1.0 Release
* **Forensic Download Engine & Media3 Notification Integration:**
  - Diagnosed bridge communication gap where download completion and failure states were not forwarded to the JS queue manager.
  - Resolved concurrency slot lockups in `download-queue-manager.ts` by ensuring failure, cancellation, and bridge timeouts unconditionally release active slots.
  - Registered native Media3 `DownloadManager.Listener` in `DownloadUtil.kt` propagating real-time terminal and progress events.
  - Implemented genuine foreground download notifications in `AuraDownloadService.kt` (`FOREGROUND_SERVICE_DATA_SYNC`).
* **Offline Scoped Storage Backup & Recovery Engine (`Documents/AuraMusic/backup.json`):**
  - Architected `LocalBackupManager.kt` and `local-backup.service.ts` for account-free user state persistence across fresh installations.
  - Added cold-start backup scan on first launch prompting returning users to restore previous libraries immediately.
  - Added debounced auto-sync to public storage on database entity mutations and app backgrounding (`onStop`).
  - Implemented manual "Backup Now" and "Restore Library" UI in Settings with SHA-256 integrity verification.
  - Disabled legacy Google Cloud Backup in UI with "Temporarily disabled" notice while keeping backend code intact.
* **Queue Navigation Ergonomics & Non-Intrusive Playback Selection:**
  - Queue sheet opened from Now Playing automatically and smoothly scrolls to currently active track matching unique item identity.
  - Tapping a track from Home, Search, Downloads, or Liked Songs starts background playback leaving user on current screen with mini-player sync.
* **In-Screen Library Search, Universal Haptics & 60 FPS Motion System:**
  - Added fast local substring search to `downloads.tsx` and Liked Songs (`library.tsx`).
  - Added persistent Haptics toggle in Settings and standardized native tactile feedback across interactive surfaces.
  - Standardized physics-based motion tokens (`motion.ts`) with reduced-motion accessibility support.
  - Implemented `daily-feed-evolution.service.ts` synthesizing personalized daily mixes ("Flow", "Energy Booster", "Late Night Atmospheric") with 0ms cache cold start.
* **v3.1.0 Release Metadata Synchronization:**
  - Updated `package.json`, `app.json`, `android/app/build.gradle`, `app-version.ts`, `settings.tsx`, `LocalBackupManager.kt` to `3.1.0`, Android `versionCode 5`.
  - Updated website release configuration (`release.ts`, `FaqSection.tsx`, `ShowcasePlayerScreen.tsx`, `PrivacyPolicy.tsx`, `llms.txt`).
  - Updated all root documentation files (`CHANGELOG.md`, `README.md`, `RELEASE_NOTES.md`, `CONTEXT.md`, `MEMORY.md`).

---

### 3.9. V5 Phase 1 Android Resume and Download Screens

- **Baseline, December 4, 2026.** The reporter reproduced a brief stall after unlocking on 3.1.0 while Android still showed active playback. Exit history included low-memory kills. The baseline check did not reproduce the reported download-screen closure.
- **Changes.** Display-mode writes are conditional, stale recommendation preloads run at idle, and progress-only player events leave unchanged Zustand state alone. Downloads updates progress at row level. The detailed queue uses a virtualized SectionList.
- **Device QA.** A separately signed arm64 release APK was installed alongside the original on the iQOO Neo6. QA used application ID `com.anonymous.AuraMusic.phase1` and a separate local backup filename and directory. Version identifiers stayed at `3.1.0` and Android version code `5`.
- **Device results.** During a 12-item batch with three active transfers, both download screens opened and stayed in the same app process. Search, scrolling, section collapse, and playback from Downloads worked. Four tracks completed before the remaining QA transfers were paused. Playback continued through one secure lock/unlock cycle with Now Playing expanded, and the reporter said it felt right. No crash was logged for the QA app.
- **Other checks.** TypeScript, Android Metro export, Gradle release assembly, and focused regression checks passed. The 500-item test simulated queue grouping. A 500-transfer device test and an in-place upgrade of the published app remain unverified.
- **Baseline phone changes.** One track was downloaded and notification permission was granted on the original install during baseline testing.

---

### 3.10. V5 Phase 2 Cached Playback and Download Reliability

- **Baseline, December 5, 2026.** On `com.anonymous.AuraMusic.phase1` (iQOO Neo6, Wi-Fi, `high` download quality, 6-track *My Dear Melancholy,*), tapping Download Album logged 218 `[DownloadTrace] START` calls in 20s and duplicate `[PreResolve]`/`[Resolver]` calls; first track completion took `120.1 s` and only `3/6` finished after `>209.1 s`.
- **Changes.**
  - **Cached/offline playback:** Verified span completeness and readability (`isCacheEntryComplete`) plus representation quality (`aura_media_cache_meta`) in `DownloadUtil.kt` and `AuraPlayer.kt`, fixed `ChunkingDataSource` `Content-Range` total length reporting, and passed `localUrl` for `file://`/`content://` URIs in `playback.service.ts`.
  - **Download speed & reliability:** Shared `UnifiedStreamResolver.getInstance`, deduplicated in-flight resolutions, used `1_048_576L` chunks with resolved `User-Agent` headers (fixing CDN `403` errors observed on 1.78 MB / 2 MB chunks), added `ensureDownloadServiceActive()` for persisted `QUEUED` restarts, eliminated JS `QUEUED` -> duplicate `START` churn, added `O(N)` `enqueueDownloads`, bounded retries with offline deferral, and fixed `reconcileWithNative` + `app/downloads.tsx` queue hydration across restart.
  - **Notifications:** Aligned `AuraDownloadService` foreground notification states (`Waiting for Wi-Fi`, `Waiting for network`, `Downloading N tracks • X%`, `Preparing`, `Downloads paused`), positive terminal notification IDs, and `POST_NOTIFICATIONS` permission checks.
- **Device results (iQOO Neo6, `139002748200065`, `com.anonymous.AuraMusic.phase1`):**
  - **Offline / cached playback (airplane mode + Wi-Fi off):** Completed download *Hurt You* (`wKDU5pXhf5o`) played via `downloaded_cache` with zero stream URL resolution, sought near the end, and auto-advanced into *I Was Never There* (`OlStmta0Vh4`); full `playerCache` track *Blinding Lights* (`J7p4bzqLvCw`, not downloaded) played via `player_cache` (`STATE_READY` in `242 ms`, zero resolver calls) and completed cleanly (`201583 ms`); partial cache *STAY* (`XfEMj-z3TtA`) and uncached `5DF9aRuiOZo` failed fast offline (`[OfflinePlay][Miss]` / `Track is unavailable offline`) and resumed via online resolution once Wi-Fi reconnected (`319 ms`); local file `AUD-20261122-WA0041.opus` (`hasLocalUrl=true`, `STATE_READY` in `239 ms`) played in airplane mode.
  - **Benchmarks (`high` on Wi-Fi):** Cold un-cached 9-track *dont smile at me* (~31.2 MB) recorded `9` `START` calls, `9` resolver calls (`0` duplicates), `0.55 s` to first resolved stream (`0.67 s` for 3 concurrent starts), `10.21 s` to 1st track completion (`-tn2S3kJlyU`), `27.59 s` to 6th completion, and `35.77 s` total (`9/9`) with active audio playback remaining `PLAYING(3)`. Re-downloading *My Dear Melancholy,* finished `6/6` in `7.91 s` (with 4 tracks reusing prior `downloadCache` spans and 2 tracks, including previously 403-failing `JcVDXHeD59c`, resolving and downloading cleanly).
  - **Queue & notification parity:** Verified `Downloading 3 tracks • 48%`, `Waiting for Wi-Fi` (`3 tracks queued` matching `Dawn FM`/`Gasoline` UI rows), `Download failed` (`id=3113`) + auto-retry, Pause/Resume on `Downloads` and `Download Queue`, single-track `CANCEL`, hard `am force-stop` mid-batch resuming on Wi-Fi reconnect, and completion (`Starboy The Weeknd`, `4,053,750 B`) with `POST_NOTIFICATIONS` revoked without crashes.
- **Simulated & remaining checks:** `tests/phase2-download-queue.test.mjs` (3/3 passing, including 500-item synthetic queue stress test and unchanged-status restart hydration), `npx tsc --noEmit`, `npx expo export --platform android` (`2089` modules), and `:app:assembleRelease` (`C:\aura-v5p1-qa`) all passed. The final JS restart-hydration patch (`reconcileWithNative` + `app/downloads.tsx`) is verified in `tests/phase2-download-queue.test.mjs` and built in the latest QA APK, while re-installing that final APK (`adb install -r` timed out while phone was in active use) and locked-screen notification dump remain un-re-run on hardware before Phase 3 begins.

---

### 3.11. V5 Phase 3 Now Playing Transitions and Sleep Timer

- **Changes.**
  - **Now Playing transitions:** Added `confirmedTrack`, `confirmedTrackId`, and `confirmedTransitionSeq` to `player.store.ts` / `playback.controller.ts`; reset `positionMs = 0L` inside `AuraPlayer.kt` on track start/transition and reset `playbackProgress.positionMs` on confirmed track ID changes; guarded stale `PLAY_STARTED` events against `lastState.currentTrackId`; replaced key-based `Image` unmounting in `PlayerOverlay.tsx` with persistent dual-slot `NowPlayingArtworkStage` and `NowPlayingBackdropStage` (with `hideFallbackGlyph` in `aura-artwork.tsx` so local/missing artwork renders clean ambient gradients without fallback letters behind the card); synchronized card, backdrop, and track title/artist swipe transitions using `SWIPE_STRIDE` and boundary clamping; removed the extra loading chip and added an error retry pill.
  - **Sleep Timer & screen-off:** Implemented native Media3-owned Sleep Timer in `AuraPlayer.kt` and `AuraPlayerModule.kt` supporting duration timers, `end_of_track` (deferring `REPEAT_MODE_ONE` and ahead-of-time item pre-attachment until expiry/cancel), `1500ms` fade-out before pausing once and restoring volume (`sleepFade=1.0`) for manual resume, SharedPreferences persistence across restarts (`aura_sleep_timer`), and optional `AuraDeviceAdminReceiver` (`DevicePolicyManager.lockNow()`) screen-off on expiry. Added `sleep-timer.store.ts`, `SleepTimerSheet.tsx` (`5/15/30/45/60 min` presets, `-`/`+`/numeric custom input, `End of Track`, screen-off toggle, `Turn Off Timer`), `MoreMenuSurface` entry row, and countdown chip near controls.
  - **Local Library UI (`app/local_library.tsx`):** Fixed the `isLoading` spinner stuck behind first-visit `OnboardingModal` before permission grant, fixed `LiquidGlass` modal `flex: 1`/`height: '100%'` collapse with `flex: 0`/`height: undefined` container styling, added an `AppState` `'active'` permission sync listener, and upgraded pre-permission (`EmptyGrantState`), `OnboardingModal`, `PermissionDeniedModal`, and `EmptyNoTracksState` with matched Liquid Glass cards and `Open App Settings` recovery.
- **Device results (iQOO Neo6, `139002748200065`, `com.anonymous.AuraMusic.phase1`):**
  - **Now Playing transitions:** Verified rapid `3x` Next skips (`vCOXTEzfoJ4 -> 86kEbw4pvxU -> kMXs99tPkcg -> OeqV6oyNHc0`) with stale AOT and lyrics cancellation, horizontal swipe Next/Prev (`OeqV6oyNHc0 <-> 1XqIWr_WqM4`), Android media key `KEYCODE_MEDIA_NEXT`, cross-album artwork/backdrop swaps (`Top 100 Songs 2026` -> `International Love` -> `World's Greatest!`), natural auto-advance (`OLqaMYc9LFE -> L47IqCmBS3I`), Queue sheet, Time-Synced Lyrics sheet, Android Back collapse (`Queue`/`Lyrics` -> `Now Playing` -> `Downloads`), and Local Library OPUS playback (`AUD-20261124-WA0038`) with clean gradient backdrop (`hideFallbackGlyph`). `dumpsys gfxinfo`: `2831` frames, `13ms` P50, `15ms` P90, `18ms` P95, `5ms–6ms` GPU.
  - **Sleep Timer:** Verified `15 min` preset chip (`🌙 14:58`), timer replacement (`15 min` -> `End of Track`), `End of Track` staying armed across manual skip (`Less Than Zero` -> `Phantom Regret by Jim`), `End of Track` fade-out (`0.892 -> 0.082`) and `STATE_ENDED` pause ONCE with queue preserved and `effectiveVolume=1.0` manual resume (`PLAY_RESUMED`), `30 min` survival across `am force-stop` (`Restored persisted duration timer remaining=1794587ms`), explicit `Turn Off Timer` cancellation, and live `1 min` (`60000ms`) custom numeric input timer expiring after 60s with 20-step `1500ms` fade (`0.95 -> 0.02`), `PAUSED(2)` at `position=151430`, and `[SleepTimer] Locking / turning off screen via DevicePolicyManager` (`mWakefulness=Asleep`). Zero crash logs (`adb logcat -b crash -d`) and zero crash/ANR exits in `dumpsys activity exit-info`.
  - **Local Library UI:** Verified `EmptyGrantState` Liquid Glass screen with `READ_MEDIA_AUDIO` revoked, full uncollapsed `PermissionDeniedModal`, and automatic reload into `AUD-20261122-WA0041`/`AUD-20261124-WA0038` after permission restore.
- **Automated checks & notes:** `npx tsc --noEmit`, `node --test --test-reporter=spec tests/phase3-player-transitions-sleep.test.mjs tests/phase2-download-queue.test.mjs` (5/5 passing), `npx expo export --platform android` (`2092` modules, `7.3MB` `.hbc`), and `:app:assembleRelease` (`BUILD SUCCESSFUL in 1m 15s`) all passed on the final Phase 3 code. Live hardware duration expiry was timed end-to-end with the custom `1 min` timer and Device Admin screen-off; the `5 min` preset wall-clock wait and repeated locked-screen `End of Track` wait were not separately timed on device.

---

### 3.12. V5 Phase 4 YouTube Likes and Automatic Local Backup (PC-Verified, Device QA Pending)

- **Changes.**
  - **YouTube likes in Connected Apps:** Added paginated `fetchLikedCollection()` and `/videos?myRating=like` fallback in `YouTubeApiService` (`youtube.readonly`), filtering unavailable/private/deleted entries and preserving newest-liked-first order; normalized `- Topic` artists; added verified-`videoId` fast-path & `isAvailable === false` guard in `track-resolver.service.ts`; wired `likedCollection` into `YouTubeMusicProvider`, `ConnectedLibrariesStore` (`syncService` & `refreshLikedCollection`), `YouTubeDataCleanupService` (purge on disconnect/`AUTH_EXPIRED` and 30-day prune), `ConnectedLibrariesSection.tsx`, `app/playlist/[id].tsx`, and a dedicated `Latest YouTube Likes` section inside `app/connected_apps.tsx` strictly separated from local `useLikesStore`.
  - **Dependable automatic local backup:** Added Zustand `persist` hydration barriers, durable-field change signatures, a serialized single-flight export coordinator with `pendingAutoFollowUp` for edits arriving during an active write, AppState background flush, token/credential stripping (`stripSensitiveKeys`), and live status/timestamp subscription (`subscribeStatus`, persisted `lastLocalBackupAt`) across `local-backup.service.ts`, `settings.store.ts`, and `app/(tabs)/settings.tsx`. Hardened `LocalBackupManager.kt` (`writePayloadToDocuments`) to stage into `.staging.json` (`IS_PENDING = 1`, verified before replacing existing MediaStore backup) on API 29+ and atomic temp-file swap on `<Q`, plus defensive preference token key exclusion.
- **PC verification:** `npx tsc --noEmit`, `node --test --test-reporter=spec tests/phase4-backup-and-yt-likes.test.mjs tests/phase3-player-transitions-sleep.test.mjs tests/phase2-download-queue.test.mjs` (`8/8` passing), `npx expo export --platform android` (`2092` modules, `7.4MB` `.hbc`), and `:app:assembleRelease` (`C:\aura-v5p1-qa`, `BUILD SUCCESSFUL in 2m 59s`) all passed.
- **Device QA status:** Deferred to the end per user instruction while iQOO Neo6 was disconnected. Installing `C:\aura-v5p1-qa\android\app\build\outputs\apk\release\app-release.apk`, verifying live YouTube Music vs YouTube Data API v3 likes on an authorized test account, testing QA backup/restore/interrupted-write flows on `Documents/AuraMusicPhase1QA/phase1-test-backup.json`, and running the Phase 1 regression check remain pending device connection.

---

### 3.13. Gemini AI and Voice Assistant Removal

- **Action:** Removed all in-app Gemini copilot and Android OS voice assistant integrations (`src/features/gemini-assistant/`, `AuraSpeechModule.kt`, `shortcuts.xml`, `MEDIA_PLAY_FROM_SEARCH` handlers, and UI voice pills) across TypeScript, Kotlin, and XML per user directive.

---

### 3.14. Pure-Black Splash, Dynamic Home Categories, and YouTube Library Integration

- **Single Transparent White Splash Icon:** Added `windowSplashScreenIconBackgroundColor` (`@android:color/transparent`) to `android/app/src/main/res/values/styles.xml` on pure `#000000` (`colors.xml`) with transparent white `splashscreen_logo.png` drawables, and replaced flat circular glow views in `src/components/ui/AnimatedSplashReveal.tsx` with feathered SVG `<RadialGradient>` and a `176dp` glyph container matching Android splash sizing so only one white icon renders and fades cleanly into Home.
- **UI & Media Polish:** Added optimistic seek-lock during progress scrubbing in `PlayerOverlay.tsx`, monotonic spring smoothing for `DownloadButton` progress rings, muted dark obsidian geometric fallback artwork (`AuraArtwork`), and expanded Local Library permission modals plus audio-URI artwork filtering (`app/local_library.tsx`, `src/services/local-music.service.ts`).
- **Dynamic Music-Only Home (`home-categories.service.ts`, `HomeSkeleton.tsx`, `app/(tabs)/index.tsx`):** Switched Home to non-blocking two-phase recommendation hydration, Liquid Glass loading skeletons, strictly music-only shelves ranked dynamically from listening history and likes, and a virtualized vertical `FlashList`.
- **YouTube Music Likes & Playlists (`app/(tabs)/library.tsx`, `youtube-api.service.ts`, `google-auth.service.ts`):** Added `/videos?myRating=like` fallback inside `YouTubeApiService.fetchLikedCollection()` and matching `channelNotFound`/`youtubeSignupRequired` scope probe inside `GoogleAuthService.verifyYouTubeScope`, and added `YouTubeLibrarySection` directly in `app/(tabs)/library.tsx` displaying connected YouTube Liked Songs and Playlists alongside `app/connected_apps.tsx` (opening into `ConnectedPlaylistView` on `/playlist/[id]`). Note: Android Google Sign-In OAuth (`DEVELOPER_ERROR` code `10`) validates exact APK `applicationId` + signing certificate SHA-1 registered in Google Cloud Console project `304304144156`.

---

### 3.15. Redesign, Recommendations and Library Safety (December 2026)

This work originated on `codex/auramusic-v4.1`, recorded on 27 December 2026. The [Unreleased changelog](CHANGELOG.md#unreleased) lists the visible changes.

- **Design.** Every screen moved to shared components and one still background. The atmosphere backgrounds, constellation particles, curved name input and artist loader named in earlier entries are gone.
- **Recommendations.** `taste-model.ts`, `taste-mixes.ts` and `taste-engine.service.ts` replaced fixed-search mixes. The older generators remain as a fallback.
- **Queue faults fixed.** Smart Shuffle discarded songs past three per artist or two per album. A new list ignored shuffle. Songs added by hand landed after autoplay's.
- **Consistency faults fixed.** The notification heart was updated only for the song playing at the time. Playlist writes could reach Room out of order. History could not be read again after a restore.
- **Backup.** Only one backup existed, so a nearly empty one could replace a good one. An older copy is now kept, and restores merge instead of replacing.
- **Checks passed.** TypeScript, `npm run lint:app`, 65 of 65 Node tests, and the arm64 release build.
- **Not tested on a device.** Backup and restore changes, tablet layouts and rotation, and the new onboarding animations. The Preview (`com.anonymous.AuraMusic.preview`, backups in `Documents/AuraMusicPreview`) was installed beside the released app on the iQOO Neo6 for the owner to test.
- **Before release.** Raise `versionCode` and `runtimeVersion` together, because Kotlin code changed.

### 3.16. Connection, Setup and Opening Fixes (27 December 2026)

Found by the owner after releasing 5.0.1. The [5.0.2 changelog](CHANGELOG.md) lists the visible changes.

- **"No internet" on a new install.** The app treated a network Android had not validated yet, or one failed Google probe, as offline and stayed there. Only a missing network now counts as offline.
- **YouTube library lost.** A Google token request that failed on a weak connection was read as a sign-out, which removed the saved playlists and likes. Unreachable and signed out are now separate.
- **Search failing on the owner's Wi-Fi in the Preview.** An unreleased change put IPv4 first. Google answered searches from that network's IPv4 address with 403 "automated queries", while the same search over IPv6 returned 200. Android's own order is back, with one retry over the other kind of address after a refusal.
- **Release.** 5.0.2 uses version code 9 and runtime 9, because Kotlin code and the native splash images changed. Phones on 5.0.1 get the TypeScript fixes through `ota-android-8`, in a bundle that still calls itself 5.0.1 so the new APK is offered.

---

### V5 production candidate handoff

- The current working tree contains V5 source changes beyond Phase 1. Git has published tags through `v3.1.0`. There is no verified V4 tag in this checkout to compare with the reported working install.
- Collection detail refresh now retains playable cached or seed tracks across unavailable responses. Native browse consumes continuation pages and preserves media-type metadata for the music-only filter. Tests exercise collection refresh and the YouTube API’s one-time 401 retry using mocks.
- **Build checks.** TypeScript, the 16 Node tests, Android Metro bundling, and the arm64 Gradle release build passed. The signed artifact is `android/app/build/outputs/apk/release/AuraMusic-V5-arm64-signed.apk`. It retains application ID `com.anonymous.AuraMusic` and version identifiers `3.1.0` / `5`.
- **Device migration (6 Dec 2026).** The owner approved replacing the old installation on the iQOO Neo6 after export and checksum verification. The signed V5 release installed under the production application ID. The installed APK signer SHA-1 is `6A:E8:BE:5F:0C:1B:65:05:B3:07:AB:99:0F:0B:B2:3F:5D:C4:94:5F`. The previous signer SHA-1 was `75:B0:81:48:75:95:EA:EB:8F:B5:86:1D:5D:4B:A7:65:65:61:1B:46`.
- **Restore and playback.** The onboarding restore returned a default taste profile after the new installation had already run automatic backup. Restoring the verified pre-migration copy through the Android file picker recovered the existing profile and settings. A cold restart retained the three languages and four artists, and the new automatic backup passed checksum verification. The featured Home mix opened with ten tracks and played until paused for the smoke test. Preserve the exported backup separately until a fresh installation's restore is verified.
- **YouTube Music sign-in.** After the signed APK displayed the Google Sign-In setup error, the owner approved registering the production package and new SHA-1 in Google Auth Platform project `304304144156`. Google confirmed the creation of `AuraMusic Android V5 Release`. The project is in Testing with one registered test account. Connected Apps subsequently showed a connected account and three user playlists on the iQOO Neo6.
- **Music-only likes update.** The signed update `android/app/build/outputs/apk/release/AuraMusic-V5-Liked-Music-arm64-signed.apk` installed over the existing V5 using the same signing key. Both likes endpoints and the old-cache migration retain tracks with YouTube's Music category. TypeScript and all 17 automated tests passed. After refresh, Connected Apps and the full Liked Music list showed 29 tracks on the iQOO Neo6.

### V5.0.0 release preparation

- The release uses Android version code `6`, application ID `com.anonymous.AuraMusic`, and the V5 release key. The universal APK covers `arm64-v8a`, `armeabi-v7a`, and `x86_64`. The signed package and `SHA256SUMS.txt` are in the ignored `dist/release-v5.0.0/` directory. [Release notes](RELEASE_NOTES.md) record the checksum and the backup-first upgrade steps.
- All 17 tests, TypeScript, the website production build, Android Gradle packaging, and APK signing and alignment checks passed. The new backup test covers preventing automatic exports before onboarding or restore. The exact 5.0.0 universal APK was verified on the PC. The connected iQOO Neo6 was back on the original 3.1.0 signing certificate, so that installation was kept in place. The earlier V5 builds were tested on that phone.
- Publishing remains pending. Attach the signed APK and checksum to the GitHub release for the reviewed V5 commit. The download site reads published GitHub asset metadata. Keep the migration notice visible and describe YouTube Music as test-user-only until public OAuth access is verified.

---

## 4. Active Codebase State & Release Identifiers

* **Release Version:** `5.0.2`
* **Android Version Code:** `9` (update runtime `auramusic-android-9`)
* **In development:** See [Unreleased](CHANGELOG.md#unreleased).
* **Target / Compile SDK:** `36` (Android 16 preview compatible)
* **Min SDK:** `24` (Android 7.0)
* **License Model:** Source-available (all rights reserved; no formal OSI license)
* **Connected Libraries Status:** Personal / manual testing capability
* **Backup/Restore Status:** Scoped Storage local backup engine (`Documents/AuraMusic/backup.json`) with one older copy beside it. The older copy and merging restore are not yet tested on a device. Android cloud backup has no control in Settings.
* **Canonical website source.** `website/` ([deployment](https://listenwith-auramusic.vercel.app/)).
