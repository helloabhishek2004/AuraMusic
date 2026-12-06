# AuraMusic 4.1.0

This release continues the build previously published as 5.0.0 under the 4.1 version name.

## What's new

- Android Media3 controls are registered when playback starts, including for the notification shade, lock screen, and compatible media controllers.
- Autoplay builds a continuation from the current song and artist when the queue runs low. It preserves the current queue when you switch playlists while a recommendation is loading.
- The app shows release highlights when it finds a newer APK. The Software Update screen stays in place while checking and gives you separate download and installation controls.
- Compatible JavaScript and asset fixes can arrive as signed updates between APK releases. Native changes still require a new APK.
- Lyrics.ovh supplies a plain-text fallback when the existing lyrics providers return no match.
- Home can use the current India and global music charts, with cached results and search fallback when the charts are unavailable.
- Playlist pages put Play first, group Shuffle and Download beside it, and display artwork in a restrained glass frame.
- An occasional GitHub reminder can be closed with the X button.

## Local Library maintenance update

On Android 13 and later, Local Library requests access to music and audio. You can browse and play local tracks while keeping photo and video access disabled. AuraMusic 4.1.0 receives the signed fix over the air. If **Software Update** shows that a maintenance update is ready, tap **Restart AuraMusic** to apply it.

## Player, playlists, and downloads maintenance update

- In the player queue, each track’s options open beside its three-dot button. Like tracks, move a track to Play Next, add it to a playlist, or remove it from the queue.
- Synced lyrics return to the current line after you finish scrolling. The redundant refresh button has been removed.
- Related Songs displays a duration when the track has timing data. Playlist pages show the complete track list, and Home’s Top Tracks has larger artwork and clearer play controls.
- Failed downloads can be retried from track and collection screens. Connected playlists queue their downloads in a batch.

## Installing 4.1

The Android package uses app ID `com.anonymous.AuraMusic` and build code `7`. It supports Android 7.0 or later on arm64-v8a, armeabi-v7a, and x86_64.

- **From 5.0.0 signed with the current key.** Download 4.1 manually from GitHub and install the APK over 5.0.0. Android uses the higher build code to accept the update.
- **From the original 3.1.0.** In **Settings → Local Backup & Restore**, run **Manual Backup Now** and save a separate copy of `Documents/AuraMusic/backup.json`. Preserve any audio files you want to keep. Uninstall 3.1.0, install 4.1, and select **Restore Local Backup**. The signing key changed since that release.
- **For a first install.** Open the official APK from your browser or file manager and follow Android’s prompts.

YouTube Music sign-in remains available to registered test accounts.

[GitHub Releases](https://github.com/helloabhishek2004/AuraMusic/releases) · [Changelog](CHANGELOG.md)
