<div align="center">

  <img src="assets/images/icon.png" alt="AuraMusic Logo" width="110" style="border-radius: 26px; box-shadow: 0 16px 36px rgba(87, 39, 138, 0.45); margin-bottom: 16px;" />

  # 🎵 AuraMusic
  ### *Cinematic • Fluid • Atmospheric • Android-First*

  <p align="center">
    <b>A flagship-grade, serverless Android music player with native AndroidX Media3 playback, direct on-device stream resolution, and a signature Liquid Glass design language.</b>
  </p>

  <!-- Badges -->
  <p align="center">
    <a href="#-tech-stack"><img src="https://img.shields.io/badge/Version-v4.1.0-8A2BE2?style=for-the-badge&logo=android&logoColor=white" alt="Version" /></a>
    <a href="#-tech-stack"><img src="https://img.shields.io/badge/Platform-Android%20First-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Platform" /></a>
    <a href="#-architecture"><img src="https://img.shields.io/badge/Core-Kotlin%20%7C%20Media3-7F52FF?style=for-the-badge&logo=kotlin&logoColor=white" alt="Native Core" /></a>
    <a href="#-tech-stack"><img src="https://img.shields.io/badge/Framework-Expo%20SDK%2055-000020?style=for-the-badge&logo=expo&logoColor=white" alt="Expo" /></a>
    <a href="#-tech-stack"><img src="https://img.shields.io/badge/UI-Liquid%20Glass-FF69B4?style=for-the-badge&logo=materialdesign&logoColor=white" alt="Liquid Glass" /></a>
  </p>

  <!-- AI Engineering Badge Banner -->
  <p align="center">
    <img src="https://img.shields.io/badge/Lead%20AI%20Engineer%20%26%20PM-ChatGPT-10A37F?style=flat-square&logo=openai&logoColor=white" alt="ChatGPT - Lead Engineer & PM" />
    <img src="https://img.shields.io/badge/Crafted%20With-Google%20Antigravity-4285F4?style=flat-square&logo=google&logoColor=white" alt="Google Antigravity" />
    <img src="https://img.shields.io/badge/UI%20Design%20With-Google%20Stitch-EA4335?style=flat-square&logo=google&logoColor=white" alt="Google Stitch" />
    <img src="https://img.shields.io/badge/Assisted%20By-Claude-D97706?style=flat-square&logo=anthropic&logoColor=white" alt="Claude" />
    <img src="https://img.shields.io/badge/Prototyped%20With-OpenCode-7C3AED?style=flat-square&logo=codeforces&logoColor=white" alt="OpenCode" />
  </p>

  <p align="center">
    <a href="#-preview"><b>Preview</b></a> •
    <a href="#-why-auramusic"><b>Why AuraMusic?</b></a> •
    <a href="#-features"><b>Features</b></a> •
    <a href="#-architecture"><b>Architecture</b></a> •
    <a href="#-search--queue-intelligence"><b>Search & Queue</b></a> •
    <a href="#-tech-stack"><b>Tech Stack</b></a> •
    <a href="#-quick-start"><b>Quick Start</b></a> •
    <a href="#-ai-engineering-tooling"><b>AI Tools</b></a>
  </p>

  <sub>🚀 <b>v4.1.0</b> | Distributed as source code & standalone signed APK builds.</sub>

</div>

Download the signed Android APK from [GitHub Releases](https://github.com/helloabhishek2004/AuraMusic/releases). If you already use AuraMusic 3.1.0 or earlier, read the [4.1 migration steps](RELEASE_NOTES.md#installing-41) before installing.

---

## 🔮 Atmospheric Vision

> *"AuraMusic is not a generic music player. It is a cinematic Android-first listening experience inspired by emotional design language, layered visual depth, and native audio fidelity."*

AuraMusic pairs modern **React Native (Expo SDK 55)** UI ergonomics with a robust, bare-metal **Kotlin Native Core** powered by **AndroidX Media3 (ExoPlayer)** and **Room Database**. It bypasses intermediate server infrastructure by executing stream resolution, audio buffering, media sessions, and offline downloads directly on-device.

---

## 📸 Preview

<div align="center">

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│                                                                                  │
│                        ✨ [ LIQUID GLASS INTERFACE PREVIEW ] ✨                   │
│                                                                                  │
│   ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐            │
│   │     🏠 Home       │  │    🔍 Search      │  │   🎧 Now Playing  │            │
│   │  Dynamic Gradients│  │ Multi-Signal Rank │  │ Synced LRC Lyrics │            │
│   │  Atmospheric Blur │  │  Intent Filtering │  │ Liquid Artwork Glass│          │
│   └───────────────────┘  └───────────────────┘  └───────────────────┘            │
│                                                                                  │
│      [ High-Resolution Showcase & Demo Screen Recordings will be linked here ]   │
│                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────┘
```

*(Screenshots will be uploaded prior to the tagged v0.1.0-beta.1 GitHub release assets)*

</div>

---

## 💎 Why AuraMusic?

Most mobile music clients fall into one of two extremes: thin web wrappers with sluggish media controls, or fragile setups requiring complex self-hosted cloud proxy servers.

AuraMusic brings flagship polish directly to your Android device:

* ⚡ **Direct On-Device Stream Resolution:** Resolves raw streaming media directly in Kotlin without depending on external proxy servers or middleman scraping services.
* 🛡️ **Authoritative Native Android Pipeline:** Media timeline, playback positions, and queue states are maintained strictly in Kotlin on the Android OS thread for glitch-free playback.
* 🌌 **Liquid Glass Material:** An original aesthetic built around 38–54 blur radius hierarchies, dynamic album-art gradient tinting, and fluid gesture-driven navigation.
* 🧠 **Vibe-Aware Dynamic Continuation:** Never lets the music die. Blends online radio automix streams with local listening history affinity and diversity rules.
* 💾 **Local-First SQLite Persistence:** Instantaneous state recovery, offline cataloging, and local history tracking via an on-device Room SQLite database.

> [!NOTE]
> *AuraMusic is a source-available, lightweight personal music player and audio explorer, not a commercial replacement for licensed subscription platforms.*

---

## ✨ Features

AuraMusic includes only verified, actively implemented functionality:

### 🎧 Playback & Media Engine
* 🚀 **AndroidX Media3 / ExoPlayer Core:** Hardware-accelerated audio pipeline with low-latency decoding and adaptive buffer management.
* ⏱️ **Authoritative Native Timeline:** Zero state desynchronization between background services, lock screen, and UI widgets.
* 🔔 **Android Media Controls & Lock Screen:** Deep integration with Android `MediaSessionCompat` / Media3 `MediaSession` with reactive metadata, seekbars, and notification actions.
* 🔋 **Background Playback & Wake Locks:** Reliable background execution via Android Foreground Service (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`).
* 🎚️ **System Equalizer Delegation:** Direct intent launch to system/OEM hardware equalizers (`openSystemEqualizer`) linked to the active Android Audio Session ID.
* 🎛️ **Precise Seeking & Volume Normalization:** Smooth timeline scrubbing and software volume attenuation support.

### 🔍 Discovery & Intelligence
* 🔎 **Intelligent Search Engine:** Multi-signal matching utilizing token overlap, exact prefix matching, and Jaro-Winkler string similarity.
* 🎵 **Music-Focused Filtering:** Automatic classification that filters out podcasts, reaction videos, and UGC noise in favor of official releases.
* 🎯 **Search Intent Detection:** Accurately categorizes queries targeting tracks, artists, albums, or playlists to display contextual top-result cards.
* 🧬 **Deduplication & Canonical Merging:** Deduplicates identical re-uploads while strictly preserving intentional variants (remixes, live tours, acoustic sets).
* 🌊 **Vibe-Aware Dynamic Queue & Autoplay:** Generates 8–10 track continuation queues via mathematical scoring (`Score = Relational + Affinity + Session - Fatigue`) with strict diversity constraints (max 3 tracks per artist, max 2 per album, 4-position artist separation).

### 🌟 First-Run Onboarding & Dynamic Music Taste
* 🚀 **The Sonic Nebula Onboarding:** Cinematic 9-screen first-run experience (`app/onboarding.tsx`) featuring a living Grape Dusk atmospheric sky (`GrapeDuskAtmosphere.tsx`, optimized 77 KB WebP with smooth horizontal drift and organic scaling), scalable vector SVG logo (`AuraLogoSvg.tsx`), celestial constellation particles (`ConstellationParticles.tsx`), and Apple-grade micro-interactions.
* ✍️ **CurvedNameInput & Signature Welcome Stroke:** Fluid curved capsule name input with dynamic dual-gradient focus ring (`#BF5AF2` to `#46F5E0`), clear action, smooth keyboard handling, and a signature animated "hello" vector stroke (`WelcomeStrokeSvg.tsx`).
* 🎭 **Dynamic Artist Discovery & Avatars:** Live pill-shaped loading indicator (`ArtistDiscoveryLoader.tsx`) with rotating status phrases ("Finding best artists...", "Figuring out who is best for you...") while dynamically querying artist suggestions based on user language/genre selections. Features a 4-tier fallback hierarchy (Remote InnerTube CDN → Memory Cache → Deterministic Gradient with Initials → Icon Placeholder) with an interactive selected artist tray.
* 🌱 **Decoupled Taste Profile Prior Layer:** Strictly separates explicit onboarding cold-start preferences (`src/features/taste-profile/store/taste-profile.store.ts`) from organic listening history. Seeds Home screen carousels (`trendingSeeds`, `featuredHeroMix`, and `favorite_artists`) immediately upon launch without synthesizing fake play/completion events.
* 📉 **Mathematical Cold-Start Prior Decay:** Balances onboarding priors against organic listening history using an explicit decay formula:
  $$\text{decayFactor} = \max\left(0.1, 1.0 - \frac{\text{totalHistoryCount}}{40}\right)$$
  As organic listening signals accumulate, recommendation weighting seamlessly transitions from initial priors to verified user behavior.
* 🔄 **Backup-First Entrypoint:** "Look for Backups" button on the welcome screen automatically inspects Google Cloud restore state to recover playlists, favorites, and settings, skipping manual onboarding when valid restore data is present.
* 🛡️ **Zero-Flash Splash Gate:** Holds `SplashScreen` until fonts, taste profile, and Screen 01 mount and paint, completely eliminating the 1-frame Home screen flash on fresh installations.
* 🎛️ **Taste Profile Editor & Safe Reset:** Dedicated Settings interface (`/music_taste`) enabling continuous refinement or safe resetting of musical preferences without touching listening history, downloads, or custom playlists.

### 📚 Library & Offline Support
* 📥 **Native Download Engine:** Standalone background download manager powered by Media3 `DownloadManager` and `DownloadService` with parallel chunking and resume support.
* ✈️ **100% Offline Playback:** Seamlessly plays downloaded tracks directly from the local file cache with zero network access.
* 📜 **Synchronized Lyrics System:** Real-time synced LRC lyrics rendering powered by **LRCLIB** and **KuGou**, backed by local Room database caching and an LRU memory cache.
* 📊 **Listening History & Analytics:** Tracks local play counts, completion rates, skip actions, and daily listening sessions for on-device taste profiling.
* 📁 **Local Music Scanner:** Scans and indexes local audio tracks stored on device storage.
* 🎴 **Custom Playlists:** Full playlist CRUD (create, reorder, add/remove, pin) backed by Room database entities and TypeScript Zustand state mirrors, with one-tap track deletion.

### 🔗 Connected Libraries & Cloud Sync (Personal Testing Capability)
* 🔴 **Google / YouTube Library Sync:** Personal / manual testing capability backed by `@react-native-google-signin/google-signin` and native `play-services-auth:21.4.0` requesting minimal read-only scope (`youtube.readonly`).
* 🔑 **Google Cloud Console Registration:** Designed for personal testing; connecting successfully on physical Android devices requires registering the application ID (`com.anonymous.AuraMusic`) and release/debug keystore SHA-1 fingerprint as an Android OAuth Client ID in Google Cloud Console project `304304144156`.
* 🛡️ **Strict Google Data API Compliance:** Full automatic purge of local Authorized Data (collections, playlists, tokens) upon disconnect via `youtube-data-cleanup.service.ts`. Provides verified remote revocation signaling (`remotelyRevoked`) with direct fallback to Google Account Security Settings.
* 🌐 **Multi-Provider Library Architecture:** Unified provider abstractions for Spotify, Apple Music, and YouTube Music with batch playlist hydration and metadata reconciliation.

### ☁️ Android Auto Cloud Backup & Restore
* 🔄 **Full SQLite & State Synchronization:** Complete allowlist configuration for Android 12+ `data_extraction_rules.xml` and legacy `backup_rules.xml`, covering Room DB (`aura_music.db`, `-wal`, `-shm`), `AsyncStorage`/`RKStorage`, and `aura_player_prefs.xml` for both Google Cloud Backup and Device-to-Device transfer.
* 💾 **On-Demand Checkpointing:** "Back Up Now" action creates a local database/preferences checkpoint and dispatches `BackupManager.dataChanged()` to schedule Android Cloud Backup.
* 📦 **Selective Cloud Inclusion:** Large offline media files are intentionally excluded from cloud backups to prevent quota saturation; download queue records are preserved and reconciled post-restore.
* 📥 **Manual Cloud Restore:** Dedicated "Fetch Latest Backup" UI action in Settings allowing users to trigger restoration on demand.
* 🔔 **Native Status Notifications:** Foreground notification indicators displaying backup and restore progress, completion, and failure states.
* 🧪 **Post-Restore Integrity Validation:** Built-in `RestoreValidatorService` verifying database schema consistency, WAL journal reconciliation, and playlist integrity after fresh installation. *(Note: Local checkpointing and BackupManager scheduling are verified on-device; cross-device cloud round-trip testing is not physically verified.)*

### 🎨 Liquid Glass UI & Display Fidelity
* 🪟 **Atmospheric Glass Surfaces:** Refractive blur hierarchy (38–54 blur radius) with translucent borders and soft atmospheric lighting.
* 🏎️ **Display refresh rate.** Android requests the highest supported refresh rate for the current resolution.
* 🎨 **Dynamic Artwork Theming:** Real-time extraction of ambient gradient hues from album covers.
* 💫 **Kinetic Gestures & Motion:** Reanimated v4 gesture-driven modals, collapsible now-playing sheets, and fluid spring animations.
* ⚡ **High-Density Virtualized Lists:** Uses `@shopify/flash-list` for smooth 60–120 FPS scrolling across large playlists and search queries.

### 🧠 On-Device AI Intelligence (Gemini Nano Ready)
* ⚡ **2-Stage Recommendation Architecture:** Decouples candidate generation (30–60 track pools from Room history and online automix) from semantic ranking.
* 🛡️ **Hardware-Gated Fallback:** Designed for Android AICore / Google ML Kit GenAI Prompt API with instant, zero-stutter fallback to deterministic heuristic scoring on non-AICore chipsets.

*(Note: In-app software DSP equalizers, audio crossfade, and gapless playback toggles are intentionally excluded from the active codebase to preserve Media3 pipeline stability.)*

---

## 🏗 Architecture

AuraMusic utilizes a modular bridge architecture separating the presentation layer from hardware-sensitive media execution.

```text
React Native (Expo SDK 55)
├── Presentation Layer (Liquid Glass UI, React Navigation, Reanimated)
├── State Management (Zustand Stores)
└── Search & Queue Orchestration
        │
        ▼ React Native Bridge (NativeModules & EventEmitters)
Native Android Bridge (`com.auramusic.core.bridge`)
        ├── AuraPlayerModule (Playback lifecycle & event streaming)
        ├── AuraYouTubeModule (Search & InnerTube operations)
        ├── AuraDownloadModule (Media3 download scheduling)
        ├── AuraHistoryModule (History tracking)
        ├── AuraPlaylistModule (Room playlist CRUD)
        └── AuraLyricsModule (Multi-provider lyrics fetching)
        │
        ▼
Kotlin Music Core (`com.auramusic.core`)
        ├── YouTube / InnerTube Engine (Direct API client, protobuf payload builder)
        ├── Unified Stream Resolver (WEB_REMIX & ANDROID_VR format resolvers)
        ├── PoToken & BotGuard Manager (Headless WebView token generation)
        ├── AndroidX Media3 / ExoPlayer (Audio engine, timeline management)
        ├── AuraMediaSessionService (Android foreground service & MediaSession)
        ├── Download Engine (Media3 DownloadManager & cache storage)
        └── Room Database (SQLite storage for tracks, history, playlists, lyrics)
```

### Component Breakdown

| Layer | Technology | Primary Responsibilities |
| :--- | :--- | :--- |
| **Presentation** | React Native + Expo | Liquid Glass UI, touch interactions, route navigation, and Zustand stores. Only passes track identifiers (`videoId`) across the bridge. |
| **Native Bridge** | JNI / TurboModule Bridge | Marshals asynchronous method calls and streams continuous playback events to JS via `NativeEventEmitter`. |
| **Kotlin Core** | Kotlin Coroutines | Direct InnerTube API interactions, stream format extraction, and MediaSession lifecycle. |
| **Audio Engine** | AndroidX Media3 (ExoPlayer) | Authoritative timeline, hardware audio decoding, buffer chunking, and system notification dispatch. |
| **Local Database** | AndroidX Room (SQLite) | Persistent local storage for user playlists, listening history, downloaded track metadata, and cached lyrics. |

---

## ⚙️ Playback Architecture

```text
User Tap ──▶ Native Bridge ──▶ UnifiedStreamResolver ──▶ PoTokenManager (WebView)
                                        │
                                        ▼ (Direct HTTPS Audio Stream)
                              AndroidX Media3 ExoPlayer
                                        │
             ┌──────────────────────────┼──────────────────────────┐
             ▼                          ▼                          ▼
   Foreground Notification      MediaSessionCompat        AudioTrack Output
  (Lock Screen & Quick Settings) (WearOS, Auto, BT)      (OEM Hardware DSP)
```

1. **Authoritative Native Timeline:** The playback position, buffering states, and playlist indices are maintained exclusively within ExoPlayer on the Android main thread. The React Native UI acts as a reactive view subscribing to native state update events.
2. **Native Stream Resolution:** When a track is requested, the Kotlin `UnifiedStreamResolver` extracts unthrottled streaming URLs using a multi-stage resolution pipeline (primary `WEB_REMIX` / `ANDROID_MUSIC` format resolution with a controlled `ANDROID_VR` fallback).
3. **Headless BotGuard / PoToken Provider:** To resolve audio streams reliably, the native core utilizes an automated, headless Android WebView manager (`PoTokenManager`) to generate visitor data and proof-of-origin tokens on-device.
4. **MediaSession Integration:** A background service (`AuraMediaSessionService`) exposes an active `MediaSessionCompat` instance to Android, supporting Bluetooth headsets, Android Auto, smartwatch remotes, and lock screen media controllers.

---

## 🔍 Search & Queue Intelligence

AuraMusic implements a deterministic, multi-signal search and queue system executed directly between TypeScript and the Kotlin InnerTube client:

* 🧹 **Query Normalization:** Strips metadata clutter (`"official audio"`, `"remastered"`, `"deluxe"`, brackets, diacritics) while preserving critical musical modifiers (`remix`, `live`, `acoustic`, `slowed`, `sped up`, `cover`).
* 🎯 **Search Intent Classification:** Analyzes query structure to detect specific entity types (`ARTIST`, `ALBUM`, `PLAYLIST`, `SONG`, or discovery intents) to display contextual hero result cards.
* 📈 **Signal-Based Ranking:** Results are ranked using a composite score combining:
  * Text Relevance (Exact title/artist match, token overlap, Jaro-Winkler distance)
  * Intent Alignment (Boosts artists/albums when intended)
  * Version Integrity (Matches requested modifiers like "acoustic" or "live")
  * Music Quality Signals (Prioritizes official audio tracks over unofficial uploads and UGC)
  * Personalization Boost (Increases score for tracks already liked, downloaded, or frequently played in the local Room DB)
* 📻 **Continuation & Autoplay:** When playback reaches the end of the user-initiated queue, `AutoplayRadio` queries the streaming automix endpoint (`/v1/next`) and blends candidates with the user's on-device taste clusters using a greedy separation algorithm:

$$\text{Candidate Score} = \text{Relational} + \text{Affinity} + \text{Session} - \text{Fatigue}$$

*(Enforces greedy diversity rules: max 3 tracks per artist, max 2 per album, 4-position artist separation. No machine learning models are run on-device.)*

---

## 🔒 Local-First Philosophy

AuraMusic prioritizes user privacy, low latency, and offline resilience:

<div align="center">

| Operational Domain | On-Device Implementation (Implemented) | Remote Service Dependency |
| :--- | :--- | :--- |
| **Stream Resolution** | 📱 Handled directly in Kotlin via InnerTube | 🌐 Direct YouTube streaming endpoints |
| **Search Queries** | 📱 Local tokenization, intent & ranking | 🌐 Raw metadata from InnerTube |
| **Playback & Media** | 📱 AndroidX Media3 / ExoPlayer hardware decode | 🌐 HTTPS media stream chunks |
| **User Library & State** | 📱 100% On-device Room Database (SQLite) | 🚫 None (No remote tracking server) |
| **Offline Playback** | 📱 100% On-device Media3 local storage | 🚫 None (Zero internet required) |
| **Lyrics** | 📱 Room SQLite & LRU memory cache | 🌐 LRCLIB & KuGou APIs (Uncached only) |
| **Taste Profiling** | 📱 On-device play frequency & affinity | 🚫 None (Private to device) |

</div>

---

## 🤖 AI Engineering Tooling

AuraMusic was engineered using an advanced multi-agent AI pair programming workflow. Cutting-edge artificial intelligence agents collaborated with human engineering across every phase of the application lifecycle:

<div align="center">

| Agent / Tool | Role in AuraMusic Development | Core Contributions |
| :--- | :--- | :--- |
| <img src="https://img.shields.io/badge/OpenAI-ChatGPT-10A37F?style=for-the-badge&logo=openai&logoColor=white" height="28" /> | **Lead AI Engineer & Project Manager** | Directed end-to-end engineering strategy, project roadmap management, query normalization algorithms, fuzzy search scoring heuristics, and mathematical taste clustering formulas. |
| <img src="https://img.shields.io/badge/Google-Antigravity-4285F4?style=for-the-badge&logo=google&logoColor=white" height="28" /> | **Autonomous Systems & Polish** | Spearheaded Liquid Glass UI design implementation, Reanimated gesture physics, full-codebase auditing, download queue reconciliation, and technical documentation. |
| <img src="https://img.shields.io/badge/Google-Stitch-EA4335?style=for-the-badge&logo=google&logoColor=white" height="28" /> | **UI Making & Visual Design System** | Orchestrated UI screen layouts, Liquid Glass component styling, visual design systems, and cohesive interface aesthetics. |
| <img src="https://img.shields.io/badge/Anthropic-Claude-D97706?style=for-the-badge&logo=anthropic&logoColor=white" height="28" /> | **Lead Architecture & Governance** | Authored the Native Core migration plan, implemented the Media3 playback pipeline, created Room database schemas, and formulated architecture rules. |
| <img src="https://img.shields.io/badge/Community-OpenCode-7C3AED?style=for-the-badge&logo=codeforces&logoColor=white" height="28" /> | **Rapid Prototyping & Utilities** | Automated test script generation, command line workflows, and prototype validation across early phases. |

</div>

---

## 🛠 Tech Stack

<div align="center">

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **UI Framework** | React Native | `0.83.6` | Mobile UI framework with New Architecture support |
| **Platform Runtime** | Expo SDK | `55.0.26` | Native modules, tooling, and config plugins |
| **Language** | TypeScript | `5.3.3` | Type-safe application logic and bridge definitions |
| **Native Platform** | Kotlin | `2.1.20` | Android music core, background services, and native modules |
| **Audio Engine** | AndroidX Media3 | `1.9.2` | Native audio decoding, streaming, buffer chunking |
| **Persistence** | AndroidX Room (KSP) | `2.7.1` | SQLite persistence for tracks, history, playlists, lyrics |
| **State Management** | Zustand | `5.0.13` | Lightweight, reactive domain-driven stores |
| **Animations** | Reanimated | `4.2.1` | Native UI thread animations and gesture handlers |
| **List Virtualization**| FlashList | `2.0.2` | High-performance virtualized 120 FPS scrolling |
| **Network Client** | OkHttp3 / Ktor | `3.5.2` | Low-level HTTP requests and streaming inside Kotlin |
| **Lyrics Providers** | LRCLIB & KuGou | REST | Synchronized and plain-text lyrics sources |
| **Build System** | Gradle | `9.0` | Android native build chain and packaging |

</div>

---

## 📋 Requirements

Ensure your development environment meets the following specifications:

* **Operating System:** Windows 10/11, macOS (12+), or Linux
* **Node.js:** `>= 18.x` (Recommended: Node 20 LTS)
* **Package Manager:** `npm` (bundled with Node)
* **Java Development Kit (JDK):** **JDK 17** (Required for React Native 0.83+ and Gradle 9)
* **Android SDK:**
  * Android SDK Build-Tools `35.0.0`
  * Android Platform SDK `35` (Android 15)
  * Minimum supported device runtime: **Android 7.0 (API Level 24)**
* **Android Studio:** Recommended for managing SDKs, virtual devices (AVD), and inspecting native code.
* **Hardware:** Physical Android device with USB debugging enabled, or an Android Virtual Device (AVD).

---

## 🚀 Quick Start

### 1. Clone the Repository

```bash
git clone https://github.com/helloabhishek2004/AuraMusic.git
cd AuraMusic
```

### 2. Install Dependencies

Install the project dependencies. This automatically applies necessary native patches using `patch-package`:

```bash
npm install
```

### 3. Verify Android Environment

Verify that your `ANDROID_HOME` environment variable is configured and `adb` is accessible in your terminal:

```bash
adb devices
```

---

## 📦 Building the Android APK

Because AuraMusic contains custom native Kotlin modules (`com.auramusic.core`), it cannot run in the generic Expo Go sandbox. It must be built as a standalone native app or development build.

### Running a Development Build

To compile the native Android app and start the Metro bundler in one step:

```bash
# Start Metro bundler and compile/deploy the debug build to a connected device
npx expo run:android
```

Alternatively, you can build and launch manually using Gradle:

```bash
# 1. Build and install debug APK to device
cd android
./gradlew installDebug
cd ..

# 2. Start the Metro bundler
npx expo start

# 3. Launch application on device
adb shell am start -n com.anonymous.AuraMusic/.MainActivity
```

### Generating a Standalone Release APK

To create an optimized, standalone unsigned Release APK:

```bash
cd android
./gradlew assembleRelease
cd ..
```

Once compilation finishes, the generated APK will be located at:
```text
android/app/build/outputs/apk/release/app-release.apk
```

*(Note: In the default project configuration, the release build uses the debug keystore for testing convenience. For distribution, configure a production keystore in `android/app/build.gradle`.)*

---

## 📂 Project Structure

```text
AuraMusic/
├── android/                   # Native Android project & Kotlin Core
│   ├── app/                   # Android application module & manifest
│   │   └── src/main/java/com/auramusic/core/
│   │       ├── backup/        # Database export/import routines
│   │       ├── botguard/      # PoToken & VisitorData managers
│   │       ├── bridge/        # React Native bridge modules
│   │       ├── db/            # Room Database, DAOs, and Entities
│   │       ├── download/      # Media3 DownloadService and utilities
│   │       ├── history/       # Playback history tracker
│   │       ├── lyrics/        # Native lyrics repository & providers
│   │       ├── playback/      # ExoPlayer, MediaSession, audio pipeline
│   │       ├── stream/        # InnerTube & AndroidVR stream resolvers
│   │       └── youtube/       # YouTube/InnerTube client engine
│   └── build.gradle           # Root Gradle configuration
├── app/                       # Expo Router file-based screens & navigation
│   ├── (tabs)/                # Main tab navigation (Home, Search, Library, Settings)
│   ├── album/                 # Dynamic album view routes
│   ├── artist/                # Dynamic artist view routes
│   ├── playlist/              # Dynamic playlist view routes
│   ├── downloads.tsx          # Offline library and transfer summary
│   └── download-queue.tsx     # Detailed, virtualized transfer queue
├── assets/                    # Icons, splash screens, and static images
├── patches/                   # Dependency patches managed by patch-package
├── plugins/                   # Custom Expo Config Plugins (withAuraNative)
├── src/                       # Application TypeScript source
│   ├── components/            # Shared UI and root-level PlayerOverlay
│   ├── design/                # Design tokens (blur, spacing, typography, colors)
│   ├── features/              # Modular domain features
│   │   ├── audio/             # Native audio session & equalizer helpers
│   │   ├── lyrics/            # Synced lyrics sheet & state
│   │   ├── player/            # Player stores, controllers, and queue logic
│   │   ├── playlist/          # Playlist stores and management
│   │   ├── recommendations/   # Taste cluster & discovery models
│   │   ├── search/            # Search normalization, ranker, deduplicator
│   │   └── settings/          # User preferences and storage stats
│   ├── hooks/                 # Custom React hooks
│   ├── services/              # Native bridge bindings (native-core.ts)
│   ├── styles/                # Global style sheets
│   └── types/                 # TypeScript interfaces and contracts
├── app.json                   # Expo application configuration
└── package.json               # Node.js project manifest & dependencies
```

---

## 🤝 Contributing

Contributions to AuraMusic are welcome. To maintain architectural stability and design integrity, contributors are expected to follow these guidelines:

### Contribution Workflow
1. **Fork** the repository on GitHub.
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/<your-username>/AuraMusic.git
   cd AuraMusic
   ```
3. **Create a Feature Branch:**
   ```bash
   git checkout -b feat/your-feature-name
   ```
4. **Implement and Test:** Test your changes on a physical Android device or emulator.
5. **Verify Types and Lints:**
   ```bash
   npm run lint
   ```
6. **Commit:** Write clear, concise commit messages following standard conventional commit guidelines.
7. **Push & Open Pull Request:** Push to your fork and submit a Pull Request describing your changes and verification steps.

### Engineering Expectations
* **Respect Architectural Boundaries:** Do not embed streaming resolution or playback logic directly into React components. Keep playback inside Kotlin and state inside domain-specific Zustand stores.
* **Preserve Design Identity:** Maintain the Liquid Glass design language (prescribed blur radii, smooth springs, adaptive colors, and padding tokens). Avoid utilitarian or flat card replacements.
* **No Secret Commits:** Never commit API keys, personal credentials, or local environment configurations.
* **Validate Native Changes:** If modifying files in `android/`, verify that both debug and release builds compile without errors.

---

## 🐛 Bug Reports & Feedback

If you encounter bugs, unexpected crashes, or playback errors, please open an issue on the [GitHub Issues](https://github.com/helloabhishek2004/AuraMusic/issues) page.

Please include the following details in your report:
* **AuraMusic Version:** (e.g., `v5.0.0`)
* **Device Model:** (e.g., `Google Pixel 7`, `Samsung Galaxy S22`, `Vivo I2202`)
* **Android OS Version:** (e.g., `Android 14 / API 34`)
* **Steps to Reproduce:** Clear, sequential steps leading to the issue.
* **Expected vs Actual Behavior:** What should have happened versus what occurred.
* **Logs / Screenshots:** Attach relevant screenshots, screen recordings, or output from `adb logcat -s AuraPlayer AuraYouTube NativeCore`.

---

## 🗺 Roadmap

### Features carried forward from v3.1.0
- [x] Offline Scoped Storage Backup & Recovery Engine (`Documents/AuraMusic/backup.json`) with cold-start detection and auto-sync.
- [x] Forensic Download Engine: Media3 event listener integration and slot recovery preventing queue lockups.
- [x] Genuine native Android download notifications with active progress, completion, and failure channels (`FOREGROUND_SERVICE_DATA_SYNC`).
- [x] Evolving Daily Home Feed with deterministic personal mixes ("Flow", "Energy Booster", "Late Night Atmospheric") and daily rotating hero assets.
- [x] In-Screen search filtering across Downloads and Liked Songs library.
- [x] Persistent Universal Haptic Feedback preference and native Android tactile integration.
- [x] Unified 60 FPS Motion System (`motion.ts`) with reduced-motion accessibility support.
- [x] Queue auto-scroll to active track identity and non-intrusive background playback selection.
- [x] Complete migration to Kotlin Native Music Core & AndroidX Media3.
- [x] Direct on-device stream resolution (InnerTube WEB_REMIX & AndroidVR fallback).
- [x] On-device Room database persistence for history, lyrics, and playlists.
- [x] Multi-provider synced lyrics system (LRCLIB & KuGou).
- [x] Liquid Glass aesthetic and gesture-driven Now Playing interface.
- [x] The Sonic Nebula Onboarding (9-step atmospheric flow with animated hello stroke SVG, curved name input, and dynamic artist discovery loader).
- [x] Taste Profile prior layer with mathematical cold-start prior decay (`decayFactor = max(0.1, 1.0 - H/40)`).
- [x] Dedicated Taste Profile Editor & Safe Reset screen (`/music_taste`).
- [x] Personal connected libraries (YouTube Music, Spotify, Apple Music) with automated data purging on disconnect.
- [x] 120Hz high refresh rate hardware render synchronization.

### V5 release

- [x] **Phase 1.** Reduce work during Android unlock and while opening download screens during transfers. On the iQOO Neo6, both screens opened with three active transfers. Playback continued through a secure unlock with Now Playing expanded.
- [x] **Phase 2.** Play fully cached audio directly, harden large download batches, improve transfer speeds, and make download notifications more reliable. On the iQOO Neo6, offline playback ran directly from completed downloads, complete `playerCache` entries, and local files without resolving stream URLs, cold 9-track downloads completed `9/9` in `35.77 s` (`10.21 s` to 1st completion vs `120.1 s` before), and `Waiting for Wi-Fi`, cancel, restart recovery, and notification-denied transfers were verified.
- [x] **Phase 3.** Smooth Now Playing track transitions driven by native confirmation and a native-owned Sleep Timer. On the iQOO Neo6, rapid skips, horizontal card/backdrop/metadata swipes, auto-advance, Android media keys, local fallback gradients, Queue/Lyrics/Back navigation, `-`/`+`/numeric custom Sleep Timer inputs, `End of Track`, restart persistence, `1500ms` fade-out pause, and Device Admin screen-off on expiry were verified.
- [x] **Phase 4.** Show music-only YouTube likes in Library and Connected Apps. Verified a live refresh and automatic local backup on the iQOO Neo6.

See the [Current release notes](RELEASE_NOTES.md) for installation and migration from older APKs. [GitHub Releases](https://github.com/helloabhishek2004/AuraMusic/releases) lists published downloads.

### Planned (Near-Term)
- [ ] Enhanced local library tag editing and embedded ID3 artwork extraction.
- [ ] Custom playback speed and pitch controls via Media3 audio parameters.

### Long-Term Research
- [ ] Android Auto interface integration via Media3 `MediaLibraryService`.
- [ ] On-device local recommendation graph refinement using SQLite vectors.
- [ ] Dynamic color extraction improvements for high-contrast accessibility modes.

---

## ⚠️ Known Limitations

1. **Third-Party Stream Changes:** AuraMusic resolves streams directly from YouTube/InnerTube endpoints. If upstream service signatures or client parameters change, playback or search may experience temporary degradation until stream resolver headers or extraction logic are updated.
2. **BotGuard / PoToken Cold Start:** On initial launch or after token expiration, generating a fresh visitor token via the headless Android WebView may cause a brief delay (1–3 seconds) on the very first track resolution. Subsequent resolutions use cached tokens.
3. **Android Scoped Storage:** Local library file scanning is subject to Android Scoped Storage permissions (`READ_MEDIA_AUDIO` on Android 13+ / `READ_EXTERNAL_STORAGE` on earlier versions). Files in restricted system directories cannot be accessed.
4. **Offline Mode Scope:** Only tracks that have been explicitly downloaded via the Download action are available when the device is completely offline. Uncached search results and lyrics require internet connectivity.

---

## 📄 License & Source-Available Notice

> **Notice:** AuraMusic is currently a **source-available** project. All rights are reserved by the original author. No formal open-source license (e.g., MIT or Apache 2.0) has been granted at this time. Redistribution, commercial exploitation, or republication of compiled binaries or source code without explicit permission is prohibited. A formal license may be considered for future public releases.

---

## ⚖️ Disclaimer

AuraMusic is an independent source-available client application developed for personal study, technical research, and experimentation with modern Android audio architecture. AuraMusic does not host, store, or distribute copyrighted media files. All search results, stream pointers, and lyrics are retrieved from third-party public web APIs and user-specified endpoints. Use AuraMusic in compliance with your local laws and the terms of service of the content providers you access.

---

## 👏 Acknowledgements

AuraMusic is made possible thanks to the following open-source projects and communities:

* [React Native](https://reactnative.dev/) & [Expo](https://expo.dev/) for the cross-platform framework and tools.
* [AndroidX Media3](https://developer.android.com/media/media3) for the robust native Android media engine.
* [Software Mansion](https://swmansion.com/) for React Native Reanimated and Gesture Handler.
* [Shopify FlashList](https://shopify.github.io/flash-list/) for virtualized list performance.
* [LRCLIB](https://lrclib.net/) for providing community-driven synchronized lyrics.
* [Zustand](https://github.com/pmndrs/zustand) for predictable, minimal state management.
* [Anthropic](https://anthropic.com/), [Google DeepMind](https://deepmind.google/), [Google Stitch](https://stitch.google/), and [OpenAI](https://openai.com/) for empowering developer workflows through intelligent coding agents and design generation.

---

## ❤️ Special Thanks

> **Massive shoutout & absolute GOAT energy to [Gokul](https://github.com/Gokul7105) ([@Gokul7105](https://github.com/Gokul7105))! 🐐🔥**

Bro literally came in clutch and sponsored my **Google Antigravity** paid plan throughout the entire development grind of AuraMusic.

From the chaotic early days when playback was straight-up broken and streams were bugging, through the intense deep-dive of rewriting the native Android Media3 core, all the way to optimizing and dropping this public beta — that support kept the whole vision alive and cooking.

Legit, AuraMusic wouldn't have made it to this stage without you backing the vision. Absolute legend, real one fr fr. 🤝✨

— **Abhishek**

