# Contributing to AuraMusic

Thank you for your interest in contributing to **AuraMusic**! 🎵

AuraMusic is built with a strong focus on on-device architectural purity, atmospheric design, and native audio fidelity. We welcome contributions that align with these principles.

---

## 1. Development Setup

### Prerequisites
* **Node.js**: 24 is what the automatic checks use
* **Java Development Kit**: **JDK 17** (Required for React Native 0.83+ and Gradle 9)
* **Android SDK**:
  * Android Platform SDK `36` (compileSdk & targetSdk 36)
  * Minimum device API target: Android 7.0 (API 24)
* **Android Studio**: Configured with Android NDK and CMake 3.22.1+.
* **Hardware**: Physical Android device with USB debugging enabled, or an Android Virtual Device (AVD).

To work on the Windows app, follow [its own guide](desktop/README.md#set-up-a-pc) instead.

### Setup Steps
```bash
# 1. Clone your fork
git clone https://github.com/<your-username>/AuraMusic.git
cd AuraMusic

# 2. Install dependencies (also installs the website's packages)
npm install

# 3. Verify TypeScript check
npx tsc --noEmit

# 4. Run on a connected Android device or emulator
npx expo run:android
```

---

## 2. Branch Workflow

* Always branch off `master`:
  ```bash
  git checkout master
  git pull origin master
  git checkout -b feat/your-feature-name
  # or
  git checkout -b fix/your-bug-fix
  ```
* Name branches descriptively:
  * `feat/<feature-summary>`
  * `fix/<bug-summary>`
  * `perf/<optimization-summary>`
  * `docs/<documentation-summary>`

---

## 3. Architecture Preservation & Rules

AuraMusic has strict architectural boundaries to preserve Media3 pipeline stability and memory efficiency:

1. **Native Authority for Audio**: Never place raw streaming, audio decoding, or timeline management logic in JavaScript. The Kotlin Native Core (`com.auramusic.core.playback`) is the single source of truth for audio playback.
2. **On-Device Stream Resolution**: Never introduce middleman cloud proxy scrapers or external backend server dependencies. Stream resolution remains on-device inside Kotlin.
3. **Decoupled Taste Profile Prior Layer**: Choices made during setup live in `taste-profile.store.ts`; they must NEVER synthesize fake playback events into Room listening history. Recommendation hydration decays this prior gracefully (`decayFactor = max(0.1, 1.0 - H/40)`).
4. **Zustand State Isolation**: JavaScript domain stores (`player.store.ts`, `download.store.ts`, etc.) must remain reactive consumers of native events, not state duplicators.
5. **Design**: Build pages from `src/components/ui` and take colors, radii and springs from `src/design`. Glass is for floating bars and sheets. Purple marks only what is playing, liked or chosen. No neon, glows or sparkle icons.
6. **Tablets**: Use `useScreenLayout()` for anything that depends on the screen size. A size read once at launch is wrong after a rotation.
7. **Motion and accessibility**: Every animation needs a calm version for Reduce Motion, and every button needs a label.
8. **No Discarded Audio Features**: Do NOT attempt to reintroduce in-app software DSP equalizers, crossfade, or app-level gapless toggles without prior RFC discussion; native Media3 handles gapless timeline transitions naturally.

---

## 4. Coding Standards

* **TypeScript**: Strict type compliance (`noImplicitAny`). Do not use `any` unless absolutely forced by external untyped libraries.
* **Kotlin**: Idiomatic Kotlin coroutines (`Dispatchers.IO` for disk/network, `Dispatchers.Main` for UI/ExoPlayer), structured concurrency (`SupervisorJob`), and null-safety.
* **Code Formatting**: Clean indentation, self-documenting naming, and preservation of existing docstrings.

---

## 5. Testing Expectations

Before opening a pull request, you must verify:

1. **Types, Tests, and Lint** (GitHub runs the same checks on every pull request):
   ```bash
   npm run typecheck
   npm test
   npm run lint:app
   ```
2. **Native Android Compilation**:
   ```bash
   cd android
   ./gradlew compileDebugKotlin
   ./gradlew assembleDebug
   cd ..
   ```
   Builds target ARM phones. For an x86 emulator, add `-PreactNativeArchitectures=x86_64`.
3. **Physical Device Verification**:
   * App boots cleanly without crashing.
   * Search queries return relevant tracks.
   * Playback starts and seek controls respond.
   * Shuffle a long playlist and check that the queue still has every song.
   * For backup changes, back up, change something, restore, and check that the newer change is still there.
   * For layout changes, check a phone and a tablet size, upright and on its side.
   * Lock and unlock the device while audio plays with Now Playing expanded. Verify that system media controls work, the app regains focus, progress advances, and play/pause remains responsive.
   * Open Downloads and Download Queue with active transfers. Check scrolling, local search, section expansion and collapse, and progress updates through completion.
   * For unlock or download-closure reports, record the build, Android version, and active transfer count. Use `adb logcat -b crash -d` and `adb shell dumpsys activity exit-info com.anonymous.AuraMusic` to distinguish an app crash from a system process kill.

When testing a separately signed APK alongside an installed release, use a distinct application ID and a separate local backup filename and directory. Record the device transfer count and identify any simulated queue checks.

---

## 6. Pull Request Expectations

* Title your PR using Conventional Commits format (e.g., `feat: add album track duration badges`, `fix: prevent playback state desync on headset disconnect`).
* Fill out the PR description with:
  * Motivation and context
  * Specific files modified
  * Evidence of testing (screenshots, device tested, logcat verification)
* Keep PRs atomic and focused. Do not combine unrelated refactors with bug fixes.

---

## 7. Issue Workflow

* Check existing issues before opening a new one to avoid duplicates.
* Use the provided issue templates:
  * [Bug Report](.github/ISSUE_TEMPLATE/bug_report.md)
  * [Feature Request](.github/ISSUE_TEMPLATE/feature_request.md)
  * [Performance Issue](.github/ISSUE_TEMPLATE/performance_issue.md)
* For security vulnerabilities, follow the private disclosure process in [SECURITY.md](SECURITY.md).

## Android updates between APK releases

The Android APK checks the signed update endpoint from the same site used for AuraMusic downloads. A new APK and runtime version are required whenever Android code, native dependencies, or the bundled signing certificate changes.

For JavaScript and asset changes compatible with Android build 9 (5.0.2):

1. Export the reviewed source with `npx expo export --platform android --output-dir dist/android-update-export`.
2. Run `node scripts/pack-android-update.mjs dist/android-update-export dist/packed-android-update PRIVATE_KEY_PATH` with the matching OTA private key kept outside Git.
3. In an isolated checkout of the `ota-android-9` branch, copy the new bundle and assets alongside the existing ones. Replace `manifest.json` and `manifest.sig` together in one commit. Retain older content-addressed assets for clients still downloading them.
4. Review the commit before pushing it. Check a compatible release build by reopening the app, then restarting when the update is ready. To roll back a JavaScript patch, repack and sign the last known good source so it has a newer update timestamp.

Phones on 5.0.1 read `ota-android-8`. Export that bundle with version 5.0.1, version code 8 and runtime `auramusic-android-8`, so those phones are still offered the newer APK. Keep the 5.0.1 opening animation in it, because the new one needs the images inside the 5.0.2 APK.

For the 4.1 upgrade prompt, use a clean checkout of bc2e559 and apply scripts/v41-upgrade.patch from the 5.0.1 source. Export and sign with the build 7 configuration, then publish to ota-android-7 only after verifying the public APK. Never send the build 8 bundle to build 7.
