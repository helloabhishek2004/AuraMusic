# AuraMusic Desktop

A music player for Windows, built with Rust, Tauri and React. Mac and Linux are planned from the same code.

**[Download AuraMusic for Windows](https://listenwith-auramusic.vercel.app/download)** (Windows 10 and 11, 64-bit).

**Status (1.0.0, released 1 January 2027):** a working player with a Mac-style glass interface. It finds and plays music online, plays the music on the PC, and keeps likes, playlists, history and lyrics on the device. It plays nearly every audio format, stays beside the clock, has a mini player, speaks 31 languages, from right to left where needed, and updates itself.

- [CONTEXT.md](CONTEXT.md): how it is built, what was decided and why, and what comes next
- [CHANGELOG.md](CHANGELOG.md): what changed
- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md): licences of the parts we ship

## Find, play and keep music

Search shows matching tracks from the PC even while online results are loading. Choose **Free Music** to search Internet Archive releases. Open a record to play it, download individual songs or save the whole record. Mixed playlists show how many eligible songs can be saved. The app checks the licence again before downloading. Downloads are stored in the Music folder and can play offline.

YouTube songs use the embedded player. Quality, output device and equalizer settings apply to files and free music. See [online playback limitations](CONTEXT.md#youtube) before distribution.

The player bar, the Mini Player and the controls of Now Playing bend what is behind them. The window shrinks into the Mini Player and grows back. Ctrl+K opens a see-through search. Choose the app language from the dropdown during setup or in Settings. Clear Mini Player reads the screen area behind its window in memory. Turn it off in Settings to include the window in screenshots.

## Set up a PC

1. Install [Rust](https://rustup.rs) and Node.js 24 or later.
2. Install the Visual Studio 2022 Build Tools with **Desktop development with C++**.
3. In this folder, run:

```powershell
npm install
npm run setup
```

`npm run setup` downloads the audio engine, libmpv, and checks it against a fixed checksum. It is not stored in Git.

## Commands

| Command | What it does |
|---|---|
| `npm run app` | Runs the app and reloads it as you edit |
| `npm test` | Tests the library and the player, using the real audio engine with no sound |
| `npm test -- -- --ignored` | Runs optional checks that require external services or local fixtures |
| `npm run languages` | Checks that every text exists in every language |
| `npm run build` | Does that check, type-checks and builds the interface |
| `npm run bundle` | Builds and signs the installer in `src-tauri/target/release/bundle/nsis` |
| `node scripts/verify-installer.mjs` | Verifies both updater signatures, signed filename and version, and checks for newer build inputs |
| `npm run publish -- --dry-run` | Shows what publishing this version to GitHub would do. Without `--dry-run` it does it |

Tauri caches NSIS and its plugin under `src-tauri/target/.tauri` for subsequent builds. An initial build needs access to the official Tauri release archives. The updater signature is separate from Windows Authenticode.

The signing key is needed for `bundle` and `publish`. [Updates](CONTEXT.md#updates) says where it is.

## Folders

```text
desktop/
├── scripts/                  Fetching libmpv, checking languages, signing, building and publishing
├── src/                      Interface (React and TypeScript)
│   ├── core.ts               Everything the interface can ask Rust to do
│   ├── store.ts              What the interface knows, and where it is
│   ├── NowPlaying.tsx        Lyrics, the song and the queue, side by side
│   ├── Mini.tsx              The mini player's window
│   ├── Outputs.tsx           Choosing the speakers or headphones
│   ├── OnlinePlayer.tsx      Plays online songs, unseen
│   ├── Palette.tsx           Ctrl+K: search over everything
│   ├── words.ts              The language of the interface
│   ├── languages/            One file of texts for each language
│   ├── keys.ts               Keyboard shortcuts and mouse buttons
│   ├── gestures.ts           Throwing and dragging
│   ├── taste.ts              Languages, genres and artist suggestions
│   ├── Glass.tsx             The liquid glass that bends light
│   ├── Knob.tsx              The glass knobs of switches and sliders
│   ├── Morph.tsx             Menus that grow out of their button
│   ├── Pill.tsx              The highlight that slides
│   ├── pages/                Home, Search, library pages, Settings, About, Welcome
│   └── vendor/               Liquid Glass optics from freedesignmd (MIT)
└── src-tauri/
    ├── nsis/                 The installer's pages and pictures, and Explorer's menu
    ├── capabilities/         What each window is allowed to use
    └── src/
        ├── lib.rs            App start-up and commands
        ├── player.rs         Queue and playback state
        ├── mpv.rs            libmpv bindings
        ├── youtube.rs        Online search, Home, albums, artists, playlists, radio
        ├── window.rs         The window, sign-in start, and how it names itself
        ├── crossing.rs       The window turning into the Mini Player and back
        ├── library.rs        Folder scan, search and SQLite
        ├── saved.rs          Likes, playlists, history, backup
        ├── opening.rs        Files opened from Explorer or dropped on the window
        ├── sources.rs        Where songs with their own audio address come from
        ├── free.rs           Free music from the Internet Archive
        ├── downloads.rs      Saving free music
        ├── fresh.rs          Starting as new after a new installation
        ├── listening.rs      Recommendations and Your Listening
        ├── shuffle.rs        Smart Shuffle
        ├── about.rs          Details of a song and its artist
        ├── storage.rs        Cache and disk use
        ├── keeper.rs         Automatic backup
        ├── updates.rs        New versions from GitHub
        ├── network.rs        Metered and lost connections
        ├── settings.rs       Settings and the equalizer
        ├── lyrics.rs         Lyrics from files, LRCLIB, KuGou and Lyrics.ovh
        ├── latin.rs          Writing other scripts in English letters
        ├── tray.rs           The icon beside the clock
        ├── taskbar.rs        Buttons under the taskbar preview
        ├── notices.rs        Song notifications
        └── media_controls.rs Media keys and the Windows media panel
```
