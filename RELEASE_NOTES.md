# AuraMusic 5.0.0

V5 improves playback after unlocking, offline listening, and large download batches. It also adds a sleep timer and brings your latest liked music into the Library.

## What's new

- **Playback and Now Playing.** Playback uses complete downloaded or cached audio when available, including offline. After unlocking or skipping, the player does less work to keep the screen responsive and track transitions smooth.
- **Downloads.** The queue handles larger batches, retries temporary failures, recovers after a restart, and shows clearer Android notifications for progress, waiting, and completion. Both download screens remain responsive during transfers.
- **Liked Music.** Connect YouTube Music to see music you liked on YouTube and YouTube Music, newest first. AuraMusic uses YouTube's Music category and keeps user playlists in their own section.
- **Local backup.** AuraMusic automatically backs up library metadata and preferences to `Documents/AuraMusic/backup.json`. On first setup it waits until onboarding or restore is complete before writing an automatic backup.
- **Sleep timer.** Set a duration or pause at the end of the track. The timer can fade playback out and optionally lock the screen if you enable that permission.
- **Home and Library.** Home loads personalized music collections progressively, and collection pages keep their last playable tracks when a refresh fails. Local Library permissions and empty states are clearer.
- **Removed.** The Gemini assistant and OS voice-assistant integrations have been retired.

## Installing V5

V5 keeps the same Android app ID and uses a new release signing certificate. If you already installed a V5 build signed with that certificate, Android can apply this update in place.

For the older published release, including v3.1.0, use these steps:

1. In AuraMusic, open **Settings → Local Backup & Restore → Manual Backup Now**. Copy `Documents/AuraMusic/backup.json` somewhere safe outside the app and keep it until you confirm the restore.
2. Keep separate copies of any audio files you need. The backup covers library metadata and preferences. In-app downloads and cache may need to be downloaded again, and connected accounts may need a new sign-in.
3. Uninstall the older AuraMusic, install the signed V5 APK, then select **Restore Local Backup**. Use **Choose File** to restore the saved copy if needed.
4. Verify your library and preferences before discarding the saved copy.

YouTube Music sign-in currently requires an account on the Google project's test-user list. Local playback, downloads, and local backup are available without connecting a YouTube account.

## Android package

- App ID `com.anonymous.AuraMusic`
- Version `5.0.0` and Android version code `6`
- Android 7.0 or later
- Release asset `AuraMusic-v5.0.0-universal.apk`
- Architectures `arm64-v8a`, `armeabi-v7a`, and `x86_64`
- Size 97,260,473 bytes
- SHA-256 `e148ff683741a0abefd34ecb7d187988cf7d5bbab771928bc21bd3265bac7e90`

[GitHub Releases](https://github.com/helloabhishek2004/AuraMusic/releases) · [Changelog](CHANGELOG.md) · [Previous v3.1.0 release](https://github.com/helloabhishek2004/AuraMusic/releases/tag/v3.1.0)
