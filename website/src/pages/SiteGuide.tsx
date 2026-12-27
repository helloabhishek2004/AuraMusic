import { questions } from '../lib/faq';
import type { ReactNode } from 'react';
import { AuraLogo } from '../components/AuraLogo';
import { DIRECT_APK_DOWNLOAD_URL, FALLBACK_RELEASE, GITHUB_RELEASES_PAGE } from '../lib/release';
import { QUALIFIED_NAME, REPOSITORY, STUDIO_NAME, STUDIO_URL, type SeoRoute } from '../lib/seo';

export type GuideRoute = Exclude<SeoRoute, 'home' | 'privacy' | 'terms'>;

const support = 'https://github.com/helloabhishek2004/AuraMusic/issues';
const linkClass = 'font-semibold text-[#DAB9FF] underline underline-offset-4';

function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className={linkClass}>{children}</a>;
}

const content: Record<GuideRoute | '404', { title: string; body: ReactNode }> = {
  faq: {
    title: 'AuraMusic FAQ',
    body: <>
      {questions.map(([question, answer]) => <section className="space-y-2" key={question}><h2>{question}</h2><p>{answer}</p></section>)}
      <p><Link href="/download">Download and install AuraMusic</Link> or <Link href="/contact">ask for help</Link>.</p>
    </>,
  },
  github: {
    title: 'AuraMusic on GitHub',
    body: <>
      <p><Link href={REPOSITORY}>View on GitHub</Link> to browse the Android project maintained by Abhishek S (@helloabhishek2004).</p>
      <h2>Where to start</h2>
      <p>The <Link href={REPOSITORY + '/tree/HEAD/android'}>Android directory</Link> contains the native Media3 player. The <Link href={REPOSITORY + '/tree/HEAD/src'}>React Native source</Link> contains the interface and playback state.</p>
      <h2>How the app is built</h2>
      <p>The interface uses React Native. A Kotlin core plays audio through AndroidX Media3 (ExoPlayer) and publishes an Android media session. Playlists, history and cached lyrics are stored in a Room database. Streams are resolved on the phone through InnerTube clients, without an AuraMusic proxy server.</p>
      <h2>Releases and checksums</h2>
      <p>Use <Link href={GITHUB_RELEASES_PAGE}>GitHub Releases</Link> for signed APKs, version history and SHA256SUMS.txt. Follow the <Link href="/download">installation guide</Link> to update your device.</p>
      <h2>Contribute or report an issue</h2>
      <p>Read the <Link href={REPOSITORY + '/blob/HEAD/CONTRIBUTING.md'}>contribution guide</Link> and check <Link href={support}>open issues</Link> before filing a report. Include your Android version and the steps that reproduce the problem.</p>
    </>,
  },
  features: {
    title: 'AuraMusic features for Android',
    body: <>
      <p>{QUALIFIED_NAME} is a free, ad-free music player for Android 7.0 and later. It plays the files on your phone, keeps completed downloads available offline and follows synced lyrics when a match exists.</p>
      <h2>Play your own music offline</h2>
      <p>Allow access to your audio files and Local Library lists them in two tabs: Songs and Folders. It finds MP3, FLAC, AAC and WAV files. Playback depends on the codecs your phone supports. You don’t need an account or a connection to play your own files.</p>
      <p>Once a supported download completes, you can play it without a connection too. Download audio that you have permission to save.</p>
      <h2>Build one queue</h2>
      <p>Mix local tracks and streamed songs in the same queue, and reorder what plays next. Shuffle keeps every song. Songs you add yourself play before the ones autoplay picks. Your last queue, song and position come back when you reopen the app.</p>
      <h2>Make playlists</h2>
      <p>Create playlists, reorder them, pin the ones you use most and add or remove songs. They are stored in a database on your phone.</p>
      <h2>Control playback your way</h2>
      <ul>
        <li>Play, pause, skip and seek from the lock screen or notification.</li>
        <li>Use the buttons on a Bluetooth headset.</li>
        <li>Set a sleep timer for 5, 15, 30, 45 or 60 minutes, a custom time, or the end of the track.</li>
        <li>Open your phone’s own equalizer from the app, if it has one.</li>
      </ul>
      <h2>Follow a song line by line</h2>
      <p>Open the lyrics view from Now Playing. When timed lyrics are available, the current line follows the playback position. Lyrics come from LRCLIB and KuGou, and lyrics you have already opened are saved on your phone. Live versions and remixes may have no match. See the <Link href="/#showcase">interactive player preview</Link>.</p>
      <h2>Back up your library</h2>
      <p>AuraMusic can save playlists, likes, history and settings to a file in your Documents folder, and restore them during setup on a new install. Audio files are not included.</p>
      <h2>Privacy and online features</h2>
      <p>The app has no ads, analytics or trackers. Online search, streaming and new lyrics connect directly to third-party services, which the privacy policy lists. Connecting an account is optional, and YouTube Music sign-in is limited to registered test accounts.</p>
      <h2>What AuraMusic doesn’t do</h2>
      <p>There is no iPhone app, built-in equalizer, crossfade or gapless playback setting.</p>
      <p><Link href="/download">Get the Android APK</Link>, <Link href="/faq">check the FAQ</Link> or <Link href="/privacy">read the privacy policy</Link>.</p>
    </>,
  },
  download: {
    title: 'Download AuraMusic for Android',
    body: <>
      <p>Get the official signed APK of {QUALIFIED_NAME}. It is free, has no ads and runs on Android 7.0 or later.</p>
      <p><Link href={DIRECT_APK_DOWNLOAD_URL}>Download the signed AuraMusic {FALLBACK_RELEASE.version} APK</Link> · <Link href={GITHUB_RELEASES_PAGE + '/tag/' + FALLBACK_RELEASE.tag}>Release notes and checksums</Link></p>
      <h2>Before you download</h2>
      <ul>
        <li>Version: {FALLBACK_RELEASE.version}, released {FALLBACK_RELEASE.publishedDate}</li>
        <li>File size: {FALLBACK_RELEASE.apkSize}</li>
        <li>Android version: 7.0 or later</li>
        <li>Processors: arm64-v8a, armeabi-v7a and x86_64</li>
      </ul>
      <h2>Which file should I download?</h2>
      <p>Choose <strong>{FALLBACK_RELEASE.apkName}</strong> from the release assets. The source code archives are for developers. Other apps share the AuraMusic name, so download only from this site or the helloabhishek2004/AuraMusic repository.</p>
      <h2>Install on Android</h2>
      <ol>
        <li>Download the APK on your phone.</li>
        <li>Open it from your browser’s downloads or a file manager.</li>
        <li>If Android asks, allow installation from that app. You can turn this permission off afterward.</li>
        <li>Confirm the installation and open AuraMusic.</li>
        <li>Allow access to music and audio to see the files on your phone.</li>
      </ol>
      <h2>Update an existing installation</h2>
      <p>Back up your library, then install the new APK over the current app. Don’t uninstall it first. Version 3.1.0 with the original signing key can’t be updated directly, so follow the migration steps in the <Link href={GITHUB_RELEASES_PAGE + '/tag/' + FALLBACK_RELEASE.tag}>release notes</Link> before removing it.</p>
      <h2>Check that the file is genuine</h2>
      <p>Each release includes SHA256SUMS.txt. Calculate the SHA-256 checksum of your APK and compare it with the entry for the same file name. On Windows, run <code>Get-FileHash</code> followed by the file name in PowerShell. If the two values differ, delete the file and download it again.</p>
      <h2>If installation fails</h2>
      <ul>
        <li>Check that your phone runs Android 7.0 or later and has enough free storage.</li>
        <li>Download the APK again in case the first download was interrupted.</li>
        <li>If Android reports a conflict with an existing app, read the release notes before you uninstall anything.</li>
      </ul>
      <h2>What works offline?</h2>
      <p>Your local music files and completed downloads can play without an internet connection. Streaming and connected services require a connection.</p>
      <p>See the <Link href="/faq">AuraMusic FAQ</Link> for device support, <Link href="/features">explore player features</Link> or <Link href="/contact">get help installing AuraMusic</Link>.</p>
    </>,
  },
  'offline-music-player': {
    title: 'Offline music player for Android, without ads',
    body: <>
      <p>{QUALIFIED_NAME} plays the music files already on your phone. Local playback needs no connection, account or subscription, and the app shows no ads.</p>
      <h2>Set it up</h2>
      <ol>
        <li><Link href="/download">Download and install the APK</Link> on Android 7.0 or later.</li>
        <li>Copy your music to the phone, for example into the Music folder.</li>
        <li>Open Local Library in AuraMusic and allow access to audio files.</li>
        <li>Choose Songs to see everything, or Folders to browse by folder.</li>
      </ol>
      <h2>What works without a connection</h2>
      <ul>
        <li>Playing MP3, FLAC, AAC and WAV files stored on your phone</li>
        <li>Playing downloads that finished while you were online</li>
        <li>Your playlists, queue and sleep timer</li>
        <li>Lyrics you have already opened</li>
      </ul>
      <h2>What needs a connection</h2>
      <p>Online search, streaming, new downloads, new lyrics and connected accounts need the internet.</p>
      <h2>Is it the right player for you?</h2>
      <p>AuraMusic suits you if you want your own files and online songs in one queue. If you want an app that never requests network access, choose a player built only for local files. AuraMusic also has no built-in equalizer, though it can open the one on your phone.</p>
      <p>Next: <Link href="/flac-player">play FLAC files on Android</Link> or <Link href="/synced-lyrics">use synced lyrics</Link>.</p>
    </>,
  },
  'flac-player': {
    title: 'How to play FLAC files on Android',
    body: <>
      <p>FLAC is a lossless format: it makes audio files smaller without discarding any of the sound. Android can decode FLAC, so you only need a player that finds your files. {QUALIFIED_NAME} does this for free and without ads.</p>
      <h2>Play your FLAC files</h2>
      <ol>
        <li>Connect the phone to your computer by USB and choose file transfer, or download the files on the phone.</li>
        <li>Copy the FLAC files into the Music folder. Subfolders are fine.</li>
        <li><Link href="/download">Install AuraMusic</Link> and allow access to audio files.</li>
        <li>Open Local Library and pick a song, or open the Folders tab.</li>
      </ol>
      <h2>If a FLAC file doesn’t appear</h2>
      <ul>
        <li>Check that the file name ends in .flac and that the copy finished.</li>
        <li>Check that AuraMusic has permission to read music and audio in Android settings.</li>
        <li>Android may need a moment to index new files. Reopen the app, or restart the phone.</li>
        <li>Folders that contain a .nomedia file are hidden from music players.</li>
      </ul>
      <h2>FLAC or MP3?</h2>
      <p>FLAC keeps all of the original audio but takes up several times more space than a typical MP3. MP3 is practical when storage is tight. Converting an MP3 to FLAC makes the file bigger and doesn’t restore lost detail.</p>
      <h2>Does Bluetooth keep FLAC lossless?</h2>
      <p>Usually not. Most Bluetooth headphones receive compressed audio, whatever the file format. Wired headphones avoid that step. The final quality also depends on your phone and headphones.</p>
      <h2>Are streamed songs lossless too?</h2>
      <p>No. Lossless playback applies to lossless files on your phone, not to songs you stream.</p>
      <p>See <Link href="/offline-music-player">what AuraMusic does offline</Link> or <Link href="/faq">read the FAQ</Link>.</p>
    </>,
  },
  'synced-lyrics': {
    title: 'Android music player with synced lyrics',
    body: <>
      <p>{QUALIFIED_NAME} highlights each line as the song reaches it. Open the lyrics from Now Playing while a song is on.</p>
      <h2>Where the lyrics come from</h2>
      <p>AuraMusic looks for timed lyrics on LRCLIB and KuGou using the song’s title, artist and length. If it finds no timed version, it may show plain text from Lyrics.ovh.</p>
      <h2>Use lyrics offline</h2>
      <p>Lyrics you open are saved on your phone, so you can read them again without a connection. Open them once while you’re online, before a flight for example.</p>
      <h2>Why a song has no synced lyrics</h2>
      <ul>
        <li>Nobody has added timed lyrics for that recording yet.</li>
        <li>It is a remix, live version or edit with a different length.</li>
        <li>The title or artist is missing or misspelled. This is common with local files.</li>
        <li>The song is instrumental.</li>
      </ul>
      <h2>Can I use my own .lrc files?</h2>
      <p>Not at the moment. AuraMusic finds lyrics online and doesn’t import .lrc files from your phone. If you rely on them, choose a player that supports .lrc files.</p>
      <p>Try the <Link href="/#showcase">interactive lyrics preview</Link> or <Link href="/download">download AuraMusic</Link>.</p>
    </>,
  },
  philosophy: {
    title: 'Music, in its element',
    body: <>
      <p>AuraMusic is an Android music player by {STUDIO_NAME}, built around listening without ads or subscription interruptions.</p>
      <h2>Your library starts on your device</h2>
      <p>Play music files you already own and back up your AuraMusic settings locally. You can connect supported services separately. Permissions and network requests are described in the <Link href="/privacy">privacy policy</Link>.</p>
      <h2>Built by Manjadikuru Studio</h2>
      <p>Read about the studio’s <Link href={STUDIO_URL + '/services'}>website and engineering services</Link> or <Link href="/contact">find the right place to reach us</Link>.</p>
    </>,
  },
  contact: {
    title: 'AuraMusic support and contact',
    body: <>
      <p>For AuraMusic bugs or feature ideas, use the <Link href={support}>project’s GitHub issues</Link>. Include your AuraMusic version, Android version and steps to reproduce the issue. Keep personal data and account details out of public reports.</p>
      <h2>Privacy and studio inquiries</h2>
      <p>For questions about data handling, refer to the <Link href="/privacy#contact">privacy contact instructions</Link>. For website services and collaborations, use the <Link href={STUDIO_URL + '/contact'}>Manjadikuru Studio contact page</Link>.</p>
    </>,
  },
  '404': {
    title: 'Page not found',
    body: <p>Return to the <Link href="/">AuraMusic homepage</Link> or <Link href="/download">download the Android app</Link>.</p>,
  },
};

export function SiteGuide({ route }: { route: GuideRoute | '404' }) {
  const page = content[route];
  return (
    <div className="min-h-screen bg-[#07070C] px-6 py-10 text-white sm:py-16">
      <header className="mx-auto flex max-w-3xl items-center gap-3 border-b border-white/15 pb-6">
        <AuraLogo size={28} className="text-white" />
        <Link href="/">AuraMusic</Link>
      </header>
      <main data-guide className="mx-auto max-w-3xl py-10 sm:py-16">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">{page.title}</h1>
        <div className="mt-6 space-y-5 text-base leading-relaxed text-white/80 [&_h2]:pt-4 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-white [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{page.body}</div>
      </main>
      <footer className="mx-auto max-w-3xl border-t border-white/15 pt-6 text-sm">
        <nav aria-label="AuraMusic resources" className="flex flex-wrap gap-5">
          <Link href="/features">Features</Link>
          <Link href="/download">Download</Link>
          <Link href="/faq">FAQ</Link>
          <Link href="/offline-music-player">Offline player</Link>
          <Link href="/flac-player">FLAC on Android</Link>
          <Link href="/synced-lyrics">Synced lyrics</Link>
          <Link href="/github">GitHub</Link>
          <button data-analytics-settings>Analytics settings</button>
          <Link href="/philosophy">Philosophy</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
