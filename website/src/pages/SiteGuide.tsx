import { questions } from '../lib/faq';
import type { ReactNode } from 'react';
import { AuraLogo } from '../components/AuraLogo';
import { DIRECT_APK_DOWNLOAD_URL, FALLBACK_RELEASE, GITHUB_RELEASES_PAGE } from '../lib/release';
import { REPOSITORY, STUDIO_NAME, STUDIO_URL, type SeoRoute } from '../lib/seo';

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
      <h2>Releases and checksums</h2>
      <p>Use <Link href={GITHUB_RELEASES_PAGE}>GitHub Releases</Link> for signed APKs, version history and SHA256SUMS.txt. Follow the <Link href="/download">installation guide</Link> to update your device.</p>
      <h2>Contribute or report an issue</h2>
      <p>Read the <Link href={REPOSITORY + '/blob/HEAD/CONTRIBUTING.md'}>contribution guide</Link> and check <Link href={support}>open issues</Link> before filing a report. Include your Android version and the steps that reproduce the problem.</p>
    </>,
  },
  features: {
    title: 'AuraMusic features for Android',
    body: <>
      <p>AuraMusic is a free Android app for listening to local tracks and downloaded music. Build playlists, follow synced lyrics when available, and control playback from the Android lock screen.</p>
      <h2>Play your own music offline</h2>
      <p>Scan your device for MP3, FLAC, AAC and WAV files, then browse and play them in Local Library. Once a supported download completes, you can play it without a connection. Download audio that you have permission to save.</p>
      <h2>Decide how you listen</h2>
      <p>Set a sleep timer, adjust sound with Android audio controls, and keep local backups of your library settings. Connected services are optional and availability depends on the provider.</p>
      <h2>Follow a song line by line</h2>
      <p>Open the lyrics view from Now Playing. When timed lyrics are available, the current line follows the playback position. See the <Link href="/#showcase">interactive player preview</Link>.</p>
      <p><Link href="/download">Get the Android APK</Link> or <Link href="/privacy">read the privacy policy</Link>.</p>
    </>,
  },
  download: {
    title: 'Download AuraMusic for Android',
    body: <>
      <p>Get the official signed APK for Android 7.0 or later. The universal build supports arm64-v8a, armeabi-v7a and x86_64.</p>
      <p><Link href={DIRECT_APK_DOWNLOAD_URL}>Download the signed AuraMusic {FALLBACK_RELEASE.version} APK</Link> · <Link href={GITHUB_RELEASES_PAGE + '/tag/' + FALLBACK_RELEASE.tag}>Release notes and checksums</Link></p>
      <h2>Which file should I download?</h2>
      <p>Choose <strong>{FALLBACK_RELEASE.apkName}</strong> from the release assets. The source code archives are for developers. To check the file, compare its SHA-256 checksum with the entry in SHA256SUMS.txt for the same release.</p>
      <h2>Install on Android</h2>
      <p>Open the downloaded APK from your browser or file manager. If Android asks, approve installation from that source. For older versions, consult the release notes for the signing-key change and backup instructions before upgrading.</p>
      <h2>What works offline?</h2>
      <p>Your local music files and completed downloads can play without an internet connection. Streaming and connected services require a connection.</p>
      <p>See the <Link href="/faq">AuraMusic FAQ</Link> for device support, <Link href="/features">explore player features</Link> or <Link href="/contact">get help installing AuraMusic</Link>.</p>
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
        <div className="mt-6 space-y-5 text-base leading-relaxed text-white/80 [&_h2]:pt-4 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-white">{page.body}</div>
      </main>
      <footer className="mx-auto max-w-3xl border-t border-white/15 pt-6 text-sm">
        <nav aria-label="AuraMusic resources" className="flex flex-wrap gap-5">
          <Link href="/features">Features</Link>
          <Link href="/download">Download</Link>
          <Link href="/faq">FAQ</Link>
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
