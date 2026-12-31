import { useSyncExternalStore } from 'react';
import { Apple, Download, Monitor, Smartphone, Terminal, type LucideIcon } from 'lucide-react';
import { GuidePage, Link, proseClass } from '../components/GuidePage';
import { dateOf, GITHUB_RELEASES_PAGE, notesOf, useReleases, type Device, type Release } from '../lib/release';

const DEVICES: { device: Device; name: string; needs: string; about: string; icon: LucideIcon }[] = [
  { device: 'windows', name: 'Windows', needs: 'Windows 10 and 11, 64-bit', icon: Monitor,
    about: 'A native player with a glass design, synced lyrics that fill as they are sung, a Mini Player and an equalizer for your own files.' },
  { device: 'android', name: 'Android', needs: 'Android 7.0 and later', icon: Smartphone,
    about: 'The signed universal APK. It plays the files on your phone, works offline and shows controls on the lock screen.' },
  { device: 'ubuntu', name: 'Ubuntu', needs: 'Planned as a .deb package', icon: Terminal, about: '' },
  { device: 'linux', name: 'Linux', needs: 'Planned as an AppImage', icon: Terminal, about: '' },
  { device: 'mac', name: 'Mac', needs: 'Planned after Linux', icon: Apple, about: '' },
];

const never = () => () => {};

/** The kind of device this page is open on. Known only in the browser. */
function thisDevice(): Device | null {
  const agent = navigator.userAgent;
  if (/Android/.test(agent)) return 'android';
  if (/iPhone|iPad/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1)) return null;
  if (/Windows/.test(agent)) return 'windows';
  if (/Mac/.test(agent)) return 'mac';
  return /Ubuntu/.test(agent) ? 'ubuntu' : /Linux/.test(agent) ? 'linux' : null;
}

function Card({ device, name, needs, about, icon: Icon, release, here }: (typeof DEVICES)[number] & { release?: Release; here: boolean }) {
  return (
    <li className="download-card" data-device={device}>
      <div className="flex items-center gap-3">
        <Icon size={24} strokeWidth={1.7} aria-hidden className="shrink-0 text-[#DAB9FF]" />
        <h2 className="text-xl font-bold">{name}</h2>
        {here && <span className="ml-auto rounded-full bg-[#46F5E0]/15 px-3 py-1 text-xs font-semibold text-[#46F5E0]">Your device</span>}
        {!here && !release && <span className="ml-auto rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">Coming soon</span>}
      </div>
      <p className="mt-2 text-sm text-white/70">{here && !release ? `Coming soon. ${needs}` : release && !about ? 'Ready to download' : needs}</p>
      {about && <p className="mt-4 text-white/80">{about}</p>}
      {release && (
        <div className="mt-auto pt-6">
          <a href={release.url} className="download-button">
            <Download size={18} aria-hidden /> Download for {name}
          </a>
          <p className="mt-3 text-center text-sm text-white/70">
            {release.version} · {release.size} · {dateOf(release)}
          </p>
          <p className="mt-1 text-center text-sm"><Link href={notesOf(release)}>What’s new in {name} {release.version}</Link></p>
        </div>
      )}
    </li>
  );
}

export function Downloads() {
  const releases = useReleases();
  const here = useSyncExternalStore(never, thisDevice, () => null);
  const files = DEVICES.filter(({ device }) => releases[device]);

  return (
    <GuidePage title="Download AuraMusic" wide>
      <p className="mt-4 max-w-2xl text-lg text-white/80">Free, without ads or an account. Get it for Windows or Android. Ubuntu, Linux and Mac come next.</p>

      <ul className="download-cards" aria-label="Versions of AuraMusic">
        {DEVICES.map((one) => <Card key={one.device} {...one} release={releases[one.device]} here={here === one.device} />)}
      </ul>

      <figure className="mt-14">
        <img src="/windows-app.webp" width={1280} height={820} loading="lazy" decoding="async" className="h-auto w-full rounded-2xl border border-white/15"
          alt="AuraMusic for Windows playing a song. The line of the lyrics being sung glows and fills with light beside the cover." />
        <figcaption className="mt-3 text-center text-sm text-white/70">Now Playing in AuraMusic for Windows, with demo music</figcaption>
      </figure>

      <div className={`mx-auto mt-10 max-w-3xl ${proseClass}`}>
        <section className="space-y-4" id="windows">
          <h2>Install on Windows</h2>
          <ol>
            <li>Download the installer and open it.</li>
            <li>Windows may say that it protected your PC, because the installer doesn’t have a paid certificate yet. Check that you downloaded it from this page or from the project’s GitHub releases. Then choose <strong>More info</strong> and <strong>Run anyway</strong>.</li>
            <li>Choose a few artists you like. AuraMusic starts from there.</li>
          </ol>
          <p>AuraMusic for Windows updates itself. Each update is signed, and one with a wrong signature is refused.</p>
          <p>Files on your PC and free music work with the equalizer and your choice of speakers, and free music can be saved for offline use. Songs from YouTube Music play online and can’t be downloaded.</p>
        </section>

        <section className="space-y-4" id="android">
          <h2>Install on Android</h2>
          <ol>
            <li>Download the APK on your phone.</li>
            <li>Open it from your browser’s downloads or a file manager.</li>
            <li>If Android asks, allow installation from that app. You can turn this permission off afterward.</li>
            <li>Confirm the installation and open AuraMusic.</li>
            <li>Allow access to music and audio to see the files on your phone.</li>
          </ol>
          <p>The APK runs on arm64-v8a, armeabi-v7a and x86_64 processors.</p>
          <h2>Update on Android</h2>
          <p>Back up your library, then install the new APK over the current app. Don’t uninstall it first. Version 3.1.0 with the original signing key can’t be updated directly, so follow the migration steps in the <Link href={notesOf(releases.android!)}>release notes</Link> before removing it.</p>
          <p>If installation fails, check that your phone has Android 7.0 or later and enough free storage, then download the APK again. If Android reports a conflict with an existing app, read the release notes before you uninstall anything.</p>
        </section>

        <section className="space-y-4" id="verify">
          <h2>Check that the file is genuine</h2>
          <p>Other apps share the AuraMusic name, so download only from this site or the helloabhishek2004/AuraMusic repository. To check a file on Windows, run <code>Get-FileHash</code> followed by its name in PowerShell. The SHA-256 checksum must match the one here. If it doesn’t, delete the file and download it again.</p>
          <dl className="space-y-4">
            {files.map(({ device }) => releases[device]!).filter((file) => file.sha256).map((file) => (
              <div key={file.name}>
                <dt className="font-semibold text-white">{file.name}</dt>
                <dd className="mt-1 text-sm break-all"><code>{file.sha256}</code></dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="space-y-4" id="coming-soon">
          <h2>Ubuntu, Linux and Mac</h2>
          <p>These versions are planned and have no date yet. They will be built from the same code as the Windows app. When one is released on GitHub, its download appears on this page.</p>
        </section>

        <p>See <Link href={GITHUB_RELEASES_PAGE}>all releases on GitHub</Link>, read the <Link href="/faq">FAQ</Link>, <Link href="/features">explore the features</Link> or <Link href="/contact">get help installing AuraMusic</Link>.</p>
      </div>
    </GuidePage>
  );
}
