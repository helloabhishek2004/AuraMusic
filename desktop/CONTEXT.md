# AuraMusic Desktop: context

Last updated: 31 December 2026

## Goal

The calm, smooth feel of Apple Music on the Mac with AuraMusic's Liquid Glass look. Light on resources, everything on the device, Windows first.

## Stack

| Part | Choice | Why |
|---|---|---|
| App shell | Tauri 2 | Rust core, uses the WebView2 already in Windows, also targets Mac and Linux |
| Audio | libmpv (LGPL build), loaded at run time | Common formats, gapless playback and audio filters |
| YouTube | YouTube Music's web endpoints for details, the official player for sound | Same results as Android, plays whole songs |
| Library | SQLite through `rusqlite` | One file, no server |
| Tags | `lofty`, then mpv for what it can't read | Old and rare formats still get a title and length |
| Media controls | `souvlaki` | System Media Transport Controls on Windows, and the same on Mac and Linux |
| Free music | Internet Archive's netlabels | Songs whose licence allows keeping them |
| Song details | MusicBrainz, Wikipedia | Free and open |
| Updates | Tauri's updater and GitHub releases | Signed, and no server of our own |
| Interface | React, TypeScript, Vite, Zustand, Motion | Can reuse the mobile app's TypeScript logic |
| Look | Our own glass, Framework7 Icons, Inter, Liquid Glass optics from freedesignmd | Apple's symbols and font may only be used on Apple's systems |
| Lyrics | LRCLIB, then KuGou, then Lyrics.ovh | The same three as the Android app |
| English letters | Our own rules for Indian scripts, Japanese kana and Korean, `any_ascii` for the rest | On the device, no service needed |

Electron ships its own Chromium. WinUI can't be used on Mac or Linux. React Native Windows has no Linux. A fully Rust interface would mean rebuilding the glass and every screen.

## Rules

1. Rust owns the queue and playback state. The interface shows it and sends commands, as with `AuraPlayer.kt` on Android.
2. mpv holds only the current file and the one after it. Its events carry the file's number, and `player.rs` ignores any about a file that is no longer current.
3. The interface sends song ids, never file paths, to play something.
4. Never edit a migration in `library.rs` that has shipped. Add a new one.
5. A folder that can't be read, such as an unplugged drive, must not remove its songs.
6. Blur only on floating parts, never on scrolling rows. Animate transform and opacity only. The one exception is a small part that changes its height, such as a menu. See Movement.
7. The interface doesn't name YouTube, except in Help, the privacy policy and the terms, where people must be told.
8. No video frame anywhere. Online songs show their artwork, and the player that makes the sound is never seen (`OnlinePlayer.tsx`). See the risk under YouTube.
9. Ask the online service for as little as possible. Search waits until typing stops, albums and playlists wait until they are about to be seen, and a refusal is not asked again for two minutes.
10. Anything that changes likes, playlists, history or files must emit `library` (`library_changed` in `lib.rs`), so open pages follow by themselves.
11. Pressing the song that is on pauses or goes on. Use `choose` in `store.ts`, not `play`, for a song in a list.
12. Never wait for the interface thread while the player is being watched (`follow` in `lib.rs`). It may be waiting for the player, and both would stop.
13. A new audio ending goes in `EXTENSIONS` in `library.rs` **and** in `AuraEachEnding` in `nsis/installer.nsh`.
14. The interface gets no file or shell access of its own. `capabilities/` lists what each window may ask for, and the mini player may ask for less.
15. Every gesture has a button or key that does the same. Shortcuts live in `keys.ts`, which also fills the page in Settings and the hints in the sidebar.
16. No text goes straight into the interface. Write `t('English text')`, or `many` and `told` (see Languages). `npm run build` fails when a language lacks one.
17. While a song plays, nothing may redraw at the screen's full rate. Every redraw behind glass blurs the window again.
18. Everything works from the keyboard and says its name to a screen reader. Text keeps a contrast of 4.5 to 1 and icons 3 to 1, also over a white cover. See Accessibility.
19. Use `inline-start` and `inline-end` in CSS, not `left` and `right`, so right-to-left languages turn around by themselves. Player controls and times stay left to right.
20. A page or list that waits shows `Loading` with the shape of what is coming, never a blank page or a spinner.

## YouTube

| Part | Android | Desktop |
|---|---|---|
| Home, search, suggestions, albums, artists, playlists, radio | `AuraYouTubeEngine.kt`, YouTube Music's own web endpoints | `youtube.rs`, the same endpoints. No key, no daily limit that we know of |
| Playable source | `InnerTubeStreamResolver.kt`, with BotGuard tokens from a hidden page | YouTube's official player in `OnlinePlayer.tsx` |
| What plays next | The song's radio | The song's radio, when the queue is about to end |

**Why the playable source differs.** YouTube served the first part of three songs, then refused the rest without a token from BotGuard, its bot check (checked 28 December 2026). This project does not get around that check. The official player plays whole songs without it: 16 of 16 songs tried from search and radio played.

Rust still owns the queue: it tells the player what to do (`VideoCommand`) and the player reports back (`VideoEvent`). One queue can hold files and online songs.

[YouTube's player rules](https://developers.google.com/youtube/terms/required-minimum-functionality) say the following. The first is **not met**:

- The player must be visible, at least 200 by 200 pixels (480 by 270 recommended), with nothing drawn over it. **The owner asked for no visible frame on 28 December 2026, so it runs unseen. YouTube could block the app for this.** `.online` in `styles.css` is the one place to change to show it again. It must not be `display: none`, which stops the sound.
- No playing in the background. **Also not met since 28 December 2026, when the owner asked for music to go on from the tray.** Before that, Rust paused online songs while the window was minimised.
- The app must name itself in the Referer header. `window.rs` does this on Windows. Mac and Linux need their own version.
- No downloads, and no separating or changing the sound. The equalizer, volume levelling and the choice of output device only reach files, downloads and free music. Quality is chosen by YouTube's player, which offers no control over it.

The search endpoints are undocumented, so they can change without notice. On 28 December 2026 search answered 403 to the development PC after an afternoon of automatic tests, while Home, albums and playback kept working. That led to rule 9. The app does not try to get around such a refusal. `youtube.rs` leaves out what it can't read, and the ignored test checks the real answers. Some of YouTube's own mixes repeat pages without end, so reading stops when a page brings nothing new.

## Measured

One development PC, 28 December 2026, release build. "Of one core" is a share of a single processor core.

| Measure | Target | Result |
|---|---|---|
| Start to a usable window | under 2 s | 1.0 to 1.2 s |
| Private memory, all processes, Home open | under 300 MB | **451 MB, over the target.** About 30 MB is the Rust app. The rest is WebView2, the online player and artwork |
| In memory while paused in the tray | as little as possible | 91 MB |
| Processor use, file playing in the tray | under 5% of one core | 5.3% |
| Processor use, online song playing | under 20% of one core | 13 to 15%, and about 47% for the first seconds |
| Processor use, paused in the tray | none | about 1% of one core |
| Scrolling Home, 75 Hz screen | no visible stutter | 68 frames a second, longest gap 15 ms |
| Opening and closing Now Playing | no visible stutter | 67 frames a second, longest gap 30 ms |

A CSS blur over the whole window for the background cost about 85 MB more, so `Backdrop.tsx` blurs a 64 pixel copy instead.

While a song played, almost all of the work was redrawing glass. In a test build, over five to six seconds each:

| Page, a file playing | Before | After |
|---|---|---|
| Full player | 67% of one core | 24% |
| A page with the player bar | 36% | 6% |
| A list with the current song's moving bars | 40% | 15% |

Eight rounds through every page left the page's parts and listeners at the same number, so nothing is being kept by mistake.

Not measured yet: a large library, older PCs, battery use, several screens with different scaling.

libmpv is a 104 MB file once installed, because this build includes video. An audio-only build would be much smaller.

## Not the same as Android

- **Downloads** are free music from the Internet Archive (`free.rs`, `downloads.rs`). Songs from YouTube can't be saved: the player's rules forbid it, and there is no playable source without getting round the bot check.
- **Haptic Feedback** has no meaning on a PC.
- **Updates** replace the whole app, in the background. There is no update of the interface alone, because the interface is inside the signed program.
- Not built: connected accounts and library import.
- Backups are in the desktop app's own format, not the mobile app's.

## Languages

English is the key: `t('Up Next')` looks the text up in `languages/<code>.json`, and English itself needs no file. Only the chosen language is loaded.

- `t` for a text, with places such as `{name}`. `many` for one or more. `told` for a text that comes from Rust. The parts in `SettingRows.tsx` translate what they are given.
- `scripts/languages.mjs` stops the build when a text or a place is missing.
- **To add a language:** put it in `TONGUES` in `words.ts`, and add its file. The tray takes its words from there (`nameTray`).
- The choice is saved as `language` and is part of a backup.
- 31 languages. Arabic, Persian, Hebrew and Urdu run from right to left: `speak` in `words.ts` sets `lang` and `dir`.
- Plurals are split by `|`, one part for each form the language has (Arabic has six). `FORMS` in `words.ts` lists them.
- `Translator`, the browser's own translation, is not available in WebView2, so languages can't be made on demand. Every one needs a file.
- Still in English: Help, Library Health, the legal pages, the installer, and the notice about staying beside the clock.
- **The translations were written by an AI and have not been read by native speakers.** Do that before a public release.

## Glass

**Glass.tsx** bends what is behind it, and bends blue 22% more and red 22% less than green, which colours the edge. Only the players and their controls use it: the player bar, the Mini Player, and the round buttons and capsules of Now Playing. Its maps come from `vendor/liquid-glass.ts` and are drawn again once a resize settles. Everything else that floats has the class `glass`, which only blurs.

- **Knobs** (`Knob.tsx`) of switches, sliders, the equalizer and the progress bar are white, and swell into a clear lens while they are held. The lens exists only then, so it costs nothing at rest. The browser's own checkbox or range input lies on top, unseen, and does the work, so keys and screen readers are as usual.
- **Clear Mini Player** has a tint of 5% and darkens nothing. Its text is white over what is dark and black over what is light. `Behind.tsx` decides from the average brightness of the picture. Measured over white, black, two greys, yellow and blue: at least 4.5 to 1. Over a picture with very light and very dark parts at once, only the soft halo helps. The opacity slider sets how frosted the glass is, or how clear the whole window is when Clear Mini Player is off.
- **The player bar** darkens what is behind it by half, because its text must be readable over a white cover.

- **Why not React Bits `GlassSurface`.** It was built in and measured on the player bar on 28 December 2026: it copies the page into a canvas for every picture and cost 115% of one core at rest. Ours costs 7 to 12%, and pages scroll at 75 frames a second. Both bend what is behind them.
- **Mini Player** (`Behind.tsx`, `behind.rs`). A web page can't see other windows, so Rust reads the part of the screen behind the window, and only when it changes. The picture stays in memory and is never saved or sent. In a release build this adds nothing measurable while the screen behind is still, and about 12 to 15% of one core while it keeps moving (27 pictures a second). To leave itself out, the window must also be left out of screenshots, so there is a switch: Clear Mini Player.

## Movement

- **Springs do not bounce**, except where a hand moved the thing. Something that opens grows out of what was pressed, and goes back there.
- **`Pill.tsx`** is the highlight in the sidebar, choices and lists. The graphics card moves it, so it stays smooth while a new page is being made. `App.tsx` makes that page only after the sidebar has answered (`useDeferredValue`).
- **`Morph.tsx`** is a menu that grows from the corner at its button and takes a new height when its content changes. **`Unfold.tsx`** makes room for a part of a page, and has the movement of the windows inside the window.
- **Window to Mini Player** (`crossing.rs`). Windows draws a live picture of the main window in a third window, which moves to the Mini Player's place and fades once that has drawn its song (`mini_drawn`). The way back is the same. The main window is cloaked meanwhile, not hidden, or its picture would be empty. A test build does not leave the moving picture out of screenshots, so it can be filmed.
- **The mouse wheel** (`glide.ts`) scrolls everything with one soft spring, so it starts gently and settles. A touchpad is smooth by itself and is left alone.
- **With less motion** nothing moves or grows, and what changes only fades. The two windows then change places at once.
- **Measured** in a test build on 31 December 2026, on a 75 Hz screen: Home, Downloads, Settings, Help and the legal pages scroll at 75 pictures a second, with at most three late ones in 1.5 seconds and none longer than 29 ms. So does a long online list. One Home scroll, just as an online song started, had one gap of 74 ms. Playing at rest took 7% of one core.

## Accessibility

Aim: WCAG 2.2 AA. Checked in a test build on 28 December 2026, and again on 31 December, with axe-core on every page, Now Playing, the menu, Ctrl+K, Welcome and the Mini Player, in English and Arabic, and with contrast measured from pixels under a white cover.

- F6 moves between the sidebar, search, the page and the player. Focus goes to the page after a page change, and back to its button when something closes.
- Radio groups use the arrow keys (`choices.ts`).
- Less motion, less transparency, more contrast and forced colours each have their own styles.
- **Not done:** a run with a real screen reader user, and with Narrator or NVDA by ear. axe finds only part of all problems, so don't claim full conformance.

## Lyrics

The line being sung (`SungLine.tsx`) glows and fills from its first word to its last. The services only say when a line starts, so how fast it fills is an estimate from its length. It is drawn 24 times a second. Lines are written in their own direction, whatever the app's language.

Local playback starts a background request in `currentLyrics.ts`. Local Files, Explorer and drops open Now Playing with Lyrics and Up Next closed. The listener can turn either on. A new explicit file open resets the panels, while advancing through the same local queue keeps the listener's choice. The current song and lyrics preferences share one pending request and one result across panel opens. Timed lyrics jump straight to the current line on first display.

`song_lyrics` checks a matching `.lrc` file, embedded tags, then the cache for the chosen script and enabled services. On metered connections, opening Lyrics explicitly allows a network lookup if those checks found nothing. Otherwise preloading can use the enabled services. The order is timed LRCLIB, KuGou, plain LRCLIB, then Lyrics.ovh. Each service has a switch in Settings.

**English Letters** first looks for a version people wrote that way, then writes the words by sound (`latin.rs`). It is not a translation. Chinese and Japanese characters are only roughly right, because their sound depends on the word.

## Finding things and filling the screen

- Horizontal shelves contain only horizontal overscroll. Vertical wheel input reaches the surrounding page. The mouse drag writes the scroll position directly and skips the glide when reduced motion is enabled.
- Up Next initially draws 80 rows. **More** reveals the next batch without changing playback order.
- After `npm run build`, run `node scripts/check-player.mjs` with Playwright available to Node and Chrome installed. It exercises native wheel input, simulated player events, panel defaults, long queues and lyrics request races using local fixtures. It does not contact music or lyrics services.
- **Ctrl+K** (`Palette.tsx`) searches controls, pages, settings, the library and online songs. A setting is found by its title through `Findable` in `SettingRows.tsx`, which the search on the Settings page uses too.
- **Artwork in Now Playing** fills the window (`Filled`), and the controls hide when the mouse rests. **F11** fills the screen. Esc goes back one step at a time.

## Music sources

Search shows local results as soon as they are available. The Local Files and Free Music tabs do not request online song suggestions. Mixed playlists and Liked Songs can download their eligible free tracks together. The Rust download queue checks the source and the provider checks the licence. No YouTube files are downloaded.

A source (`sources.rs`) is a place that gives the app a song's own audio address. Its songs play in the app's own player, so the equalizer, volume levelling, output device, quality, gapless playback and downloads work for them. `free.rs` is the one source today.

To add one, write a type with `Provider` and add it to `all` in `sources.rs`:

| Function | Needed | What it gives |
|---|---|---|
| `mark` | yes | What its ids begin with, such as `ia:`. No two sources may share one |
| `search` | yes | Collections. They appear on the Downloads page |
| `open` | yes | A collection's songs, with `Source::Free`, a marked id and the address as `path` |
| `get`, `address` | yes | A song opened before, and its address from the id alone, for playlists and history |
| `stream` | no | Another address for Data Saver or Best |
| `files` | no | What to download. Without it, downloading is refused |

- An address must still work later in the queue. Nothing asks for a new one when it runs out.
- Pictures from a new site need its address in `img-src`, in `tauri.conf.json`.
- YouTube songs are `Source::YouTube` and play in YouTube's official player. They are not a source of this kind.

## Playing files

- libmpv plays the 57 endings in `EXTENSIONS`. The ignored test `every_format_plays` reads and plays a folder of real files: 43 of 43 good ones on 28 December 2026, from 8 kbps MP3 to 192 kHz FLAC, and it refused a broken one. RealAudio, Musepack, APE, DSD, Shorten and others that ffmpeg can't write have not been tried with real files.
- **Play with AuraMusic** and **Open with** are registry entries made by the installer for the current user. They never take over a file type. On Windows 11 the first is under Show more options, because the short menu needs a signed package.
- Windows starts the app once for each chosen file. `opening.rs` gathers them for a moment and plays them as one queue. Files opened this way are not added to Local Files. The event `opened` brings up the full player.
- **Output device:** if the chosen one is unplugged, the usual one plays, and the choice comes back with the device.
- **No gap, no wait:** mpv opens the next file early and buffers online files. The next song's lyrics are looked up 15 seconds into the current one, except on metered connections.
- **Lost connection:** online songs wait and go on from the same place when Windows says it is back (`network.rs`).

- **Details of a file** come from `file_facts` in `about.rs`. A file without tags gets its title and artist from its name (`from_name` in `library.rs`).

## Windows

- **Tray** (`tray.rs`). Closing the window hides it, with one notice the first time. The switch is in Settings, and Quit is in the icon's menu or Ctrl+Q.
- **Taskbar** (`taskbar.rs`): Previous, Play and Next under the preview. **Media keys, headset buttons and the volume panel** use System Media Transport Controls (`media_controls.rs`).
- **Notifications** (`notices.rs`) name a new song, silently, only when no window of ours is showing it.
- **Mini player** (`Mini.tsx`, `window::mini`): its own window, always on top. The main window hides while it is open, after it has shrunk into it (see Movement). Every window must start WebView2 with the same arguments, or it won't open.
- **If the interface crashes,** `recover` in `window.rs` loads it again. Files and free music go on playing, because Rust plays them. Online songs stop with the interface. A missing entry is skipped during restoration. If it was the current song, playback remains paused at the beginning of the next available song, or the preceding one at the end. The queue is saved when it changes and the position every ten seconds, so both survive a crash of the whole app. Both were tried by crashing it on purpose.

## Updates

1. The app looks at `latest.json` in the `desktop-updates` release 12 seconds after opening, then every four hours.
2. It downloads a newer version, checks its signature, and installs it when the app **quits**. Closing to the tray doesn't quit. Settings and the sidebar offer to restart at once.
3. It waits for an unmetered connection, unless the listener chose otherwise, and does nothing while Windows shuts down.

Before publishing, `scripts/verify-installer.mjs` checks the existing installer against the public updater key and its signed version and filename. It rejects build inputs with newer timestamps. This is a local freshness check, so build from a clean checkout before release.

**To publish:** raise `version` in `tauri.conf.json`, `package.json` and `Cargo.toml`, add it to `CHANGELOG.md`, run `npm run bundle`, then `npm run publish -- --dry-run`, then `npm run publish`. Each version gets the tag `desktop-v<version>`. Desktop releases are never marked latest, because the Android app reads the latest release.

**The signing key** is in `%LOCALAPPDATA%\AuraMusicSigning` with its password locked to this Windows account. **Keep a copy of the key and the password elsewhere.** If they are lost, installed copies can never be updated again.

Tried from start to finish on 28 December 2026 with a test copy and a local server, 1.0.0 to 1.0.1: installed on quitting, installed with Restart to Update, settings kept, and a changed signature refused. The first release on GitHub was 1.0.0, on 1 January 2027. The [download page](https://listenwith-auramusic.vercel.app/download) reads the releases itself, so nothing on the website has to be edited after publishing. A Linux or Mac release shows there too once its files end in `_amd64.deb`, `.AppImage` or `.dmg`.

## Opening, installing and starting

- **Welcome pages** (`pages/Welcome.tsx`) follow the Android app's steps and show until `welcomed` is saved. The answers shape Home (`taste.ts`) and can be changed in Settings.
- **A new installation starts as new** (`fresh.rs`). When AuraMusic is not installed but an old library is still there, the installer leaves a file named `start-fresh`, and the app then shows the welcome pages with an empty library. The setup page offers the same as a box, not ticked, when it replaces an installed version. Updates by the app never do it. Nothing is deleted: the old library moves to `earlier` in the app's data folder, and a backup goes to Documents, which the welcome pages offer.
- **First suggestions.** Until enough is known, Home shows songs by the chosen artists, songs like theirs, then the chosen languages and genres, and only a few general rows. `CHOSEN` in `lib.rs` lets real listening take over.
- **Installer.** `nsis/installer.nsh` replaces Tauri's pages with one setup page, progress and finish. It is included by Tauri's own script, so nothing of that script is copied. The uninstaller keeps the standard Windows look and asks whether to delete the library.
- **Start at sign-in** is one registry entry, written by the installer's box and by the switch in Settings. Windows then opens the app with `--at-login`, and it waits in the tray.
- **Home** shows last time's rows at once and refreshes them after three hours. The folder check waits four seconds, so that opening comes first.
- **Minimised or hidden,** WebView2 is asked to give memory back (`rest` in `window.rs`).
- **Icons** come from `icons/icon.png`: `npx tauri icon` makes the rest.

## Next

1. Memory: find what else the interface can let go of
2. Have native speakers read the translations
3. Backup in the mobile app's format
4. A code-signing certificate, which also allows Windows 11's short right-click menu
5. Mac and Linux. `mpv_path` in `lib.rs`, `identify` in `window.rs` and `get-mpv.mjs` are Windows only today

## Decide before the first public release

- **YouTube.** The search endpoints are not a public API, here or in the Android app, and [YouTube's developer policies](https://developers.google.com/youtube/terms/developer-policies) forbid undocumented APIs without permission, so YouTube could block the app. The supported choice is the YouTube Data API: a key, and 100 searches a day for each Google project by default. YouTube also asks apps with its player to have a privacy policy people agree to first.
- **Identifier.** `studio.manjadikuru.auramusic` sets where the library is stored. Changing it later loses people's data unless it is moved.
- **Licence.** The desktop code contains nothing under the GPL. libmpv is LGPL: ship its licence text and keep it a separate file. The Android app bundles `innertubex`, whose project is GPL-3.0, so that app's "all rights reserved" notice needs checking.
- **Signing.** Without a certificate, Windows warns people about an unknown publisher.
