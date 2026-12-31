import { openUrl } from '@tauri-apps/plugin-opener';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { core, type Health } from '../core';
import { IconButton } from '../Controls';
import creator from '../creator.jpg';
import { Icon } from '../Icon';
import { Loading } from '../Loading';
import { SHORTCUTS } from '../keys';
import { Trouble } from '../Shelves';
import { run, useStore, type InfoPage } from '../store';
import { clock, size } from '../time';
import { UpdatePage } from './Update';
import { t } from '../words';

const UPDATED = '28 December 2026';

function Link({ to, children }: { to: string; children: ReactNode }) {
  return <button type="button" className="link" role="link" onClick={() => run(openUrl(to))}>{children}</button>;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="group">
      <h2>{title}</h2>
      <div className="box prose">{children}</div>
    </section>
  );
}

const CREATOR_LINKS = [
  ['globe', 'Website', 'aboutabhishek.runs-on.dev', 'https://aboutabhishek.runs-on.dev'],
  ['logo_github', 'GitHub', 'helloabhishek2004', 'https://github.com/helloabhishek2004'],
  ['logo_linkedin', 'LinkedIn', 'abhisheks20', 'https://linkedin.com/in/abhisheks20'],
];

function Creator() {
  return (
    <>
      <div className="creator">
        <img src={creator} alt="Portrait of @bh!shek" width={132} height={132} />
        <h1>@bh!shek</h1>
        <p className="kind">Creator & Developer</p>
        <p className="detail">
          AuraMusic is an independent music player crafted by @bh!shek, combining a love for music, deep software engineering, and thoughtful Liquid Glass design.
        </p>
        <button type="button" className="button primary" onClick={() => run(openUrl('https://buymeacoffee.com/helloabhisy'))}>
          <Icon name="gift_fill" size={16} /> Buy me a coffee
        </button>
      </div>
      <div className="box">
        {CREATOR_LINKS.map(([icon, name, detail, url]) => (
          <button type="button" role="link" key={url} className="setting link-row" onClick={() => run(openUrl(url))}>
            <Icon name={icon} size={19} />
            <span>{name}</span>
            <span className="quiet">{detail}</span>
            <Icon name="arrow_up_right" size={13} />
          </button>
        ))}
      </div>
    </>
  );
}

const HELP: [string, [string, string][]][] = [
  ['General', [
    ['What is AuraMusic?', 'A music player for your PC. It finds and plays songs online, plays the music files you already have, and keeps your library on this PC.'],
    ['How do I find things quickly?', 'Press Ctrl+K and type a song, a page, a setting or a control. Hold Ctrl to see the shortcuts in the sidebar.'],
    ['How do I fill the screen?', 'Press the artwork in Now Playing to fill the window with it. Press F11 for the full screen, and Esc to go back.'],
    ['Can I change the language?', 'Yes, there are 31, in Settings, under Language. Arabic, Persian, Hebrew and Urdu run from right to left. Help and the legal pages are in English.'],
    ['Can I use it without a mouse?', 'Yes. Tab moves between controls, F6 between the parts of the window, and arrow keys inside lists. Every shortcut is under Keyboard and Mouse. AuraMusic also follows the Windows settings for less motion, less transparency and contrast themes.'],
    ['Why is the Mini Player missing from my screenshots?', 'Its clear glass shows what is behind it, and for that Windows must leave the window itself out. Turn off Clear Mini Player in Settings to see it in screenshots.'],
    ['Do I need an account?', 'No. There is nothing to sign up for.'],
    ['Where does the music come from?', 'Search, Home, artists and albums come from YouTube Music, and online songs play through YouTube’s player. Your own files play straight from your folders.'],
  ]],
  ['Playing music', [
    ['Why does an online song take a moment to start?', 'It has to load over your connection first. Files on this PC start at once.'],
    ['How do I keep the music on without the window?', 'Close or minimise it. AuraMusic keeps playing beside the clock. Click its icon there to come back, or right-click it to quit. The Mini Player stays above your other windows instead.'],
    ['Which sound files can it play?', 'Nearly all of them, old and new: MP3, AAC, M4A, FLAC, WAV, AIFF, ALAC, APE, WavPack, Ogg, Opus, WMA, DSD, AC-3, DTS and many more. Right-click a file or a folder in File Explorer and choose Play with AuraMusic. On Windows 11 it is under Show more options.'],
    ['How do I change the speakers or headphones?', 'Press the speaker button in Now Playing or the Mini Player. It moves downloads, free music and your own files. Songs from YouTube Music play where Windows plays them.'],
    ['What does Smart Shuffle do?', 'It still surprises you, but leans towards artists you play and like, away from songs you skip, and keeps songs by one artist apart.'],
    ['What happens when the queue ends?', 'After an online song, AuraMusic adds similar ones. You can turn this off in Settings, under Playback. It also stops while Repeat is on.'],
    ['Why was a song skipped?', 'Some owners don’t allow their songs to play in other apps. AuraMusic tells you and goes on to the next one.'],
  ]],
  ['Downloads', [
    ['What can I download?', 'Music whose makers allow it. Open Downloads to browse thousands of records with a free licence. They are saved as ordinary files in your Music folder.'],
    ['Why can’t I download every song?', 'Songs from YouTube Music can only be streamed. To listen to them offline, add a folder of music you own in Local Files.'],
    ['Do downloads keep working if I remove AuraMusic?', 'Yes. They are normal MP3 or FLAC files, and any player can open them.'],
  ]],
  ['Sound', [
    ['Why does the equalizer not change some songs?', 'It works on downloads and files on this PC. Songs from YouTube Music arrive in a player whose sound other apps can’t change.'],
    ['What does Normalize Volume do?', 'It brings quiet and loud files closer together, so you don’t have to reach for the volume.'],
  ]],
  ['Lyrics', [
    ['Where do lyrics come from?', 'For your own files, from the file itself or a .lrc file beside it. Otherwise from LRCLIB, KuGou and Lyrics.ovh, in that order, until one has them. You can turn each one off in Settings, under Lyrics. Lyrics you have opened are kept on this PC.'],
    ['Can I read lyrics in English letters?', 'Yes. Press Aa above the lyrics, or choose English Letters in Settings. This writes how the words sound. It does not translate what they mean.'],
    ['Why are some missing?', 'Nobody has added them yet. New, instrumental and less known songs often have none.'],
  ]],
  ['Playlists and library', [
    ['How do I add songs to a playlist?', 'Open the playlist and choose Add Songs for suggestions and search, or use the ••• menu beside any song.'],
    ['How does Home choose what to show?', 'From what you play, like and skip, and the taste you chose. New rows appear as you listen more. It is all worked out on this PC.'],
    ['Will a removed drive empty my library?', 'No. Its songs stay in the list and play again when the drive is back.'],
  ]],
  ['Backup', [
    ['Where are my backups?', 'In the AuraMusic folder in your Documents. They stay there if you remove the app, and the welcome pages find them when you install it again.'],
    ['What is in a backup?', 'Your playlists, liked songs, listening history, music taste and language. Music files are not included.'],
    ['Will importing replace what I have?', 'No. It adds to your library.'],
  ]],
  ['Updates', [
    ['How does AuraMusic update?', 'By itself. A new version is downloaded while you listen and put in place when you quit the app. You can also restart into it from Settings, under Software Update.'],
    ['Will an update change my library?', 'No. Your music, playlists and settings stay as they are.'],
  ]],
];

function Help() {
  return (
    <>
      <h1>Help</h1>
      {HELP.map(([title, items]) => (
        <section className="group" key={title}>
          <h2>{title}</h2>
          <div className="box">
            {items.map(([question, answer]) => (
              <details key={question} name="help">
                <summary className="setting"><span>{question}</span><Icon name="chevron_down" size={13} /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function LibraryHealth() {
  const library = useStore((state) => state.library);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const check = useCallback(() => {
    setError('');
    core.health().then(setHealth, (failure) => setError(String(failure)));
  }, []);
  useEffect(check, [check, library]);
  const spare = health?.duplicates.flatMap((copies) => copies.slice(1)).reduce((sum, copy) => sum + copy.bytes, 0) ?? 0;

  if (error) return <Trouble error={error} again={check} />;
  return (
    <>
      <h1>Library Health</h1>
      <p className="detail">Looks at the files on this PC. Nothing is changed or deleted.</p>
      {!health && <Loading as="figures" />}
      {health && (
        <>
          <dl className="figures">
            <div><dt>Songs</dt><dd>{health.files.toLocaleString()}</dd></div>
            <div><dt>Length</dt><dd>{clock(health.seconds)}</dd></div>
            <div><dt>Size</dt><dd>{size(health.bytes)}</dd></div>
            <div><dt>Extra copies</dt><dd>{size(spare)}</dd></div>
          </dl>
          <div className="actions">
            <button type="button" className="button" onClick={() => run(core.rescan().then(check))}><Icon name="arrow_2_circlepath" size={15} /> Check Again</button>
          </div>
          {!health.missing.length && !health.duplicates.length && (
            <div className="empty"><Icon name="checkmark" size={30} /><p>{health.files ? 'Everything looks good.' : 'Add a folder in Local Files to check it here.'}</p></div>
          )}
          {health.missing.length > 0 && (
            <Part title={`Not found (${health.missing.length})`}>
              <p>These files were moved, deleted, or are on a drive that isn’t connected.</p>
              {health.missing.slice(0, 50).map((path) => <p key={path} className="path quiet">{path}</p>)}
            </Part>
          )}
          {health.duplicates.map((copies) => (
            <section className="group" key={copies[0].id}>
              <h2>{copies[0].title} · {copies[0].artist}</h2>
              <div className="box">
                {copies.map((copy, index) => (
                  <div className="setting" key={copy.id}>
                    <span className="path" title={copy.path}>{copy.path}</span>
                    <span className="quiet">{index ? 'Extra' : 'Largest'} · {size(copy.bytes)}</span>
                    <IconButton icon="folder_fill" label={`Show ${copy.path} in its folder`} size={15} onClick={() => run(core.showFile(copy.id))} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </>
  );
}

function Shortcuts() {
  return (
    <>
      <h1>{t('Keyboard and Mouse')}</h1>
      {SHORTCUTS.map(([title, items]) => (
        <section className="group" key={title}>
          <h2>{t(title)}</h2>
          <dl className="box">
            {items.map(([keys, what]) => (
              <div className="setting" key={keys}><dt>{t(what)}</dt><dd><kbd>{keys}</kbd></dd></div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

function Privacy() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="detail">AuraMusic for Windows · Updated {UPDATED}</p>
      <Part title="In short"><p>There is no account, no tracking and no AuraMusic server. Your library stays on this PC.</p></Part>
      <Part title="Kept on this PC">
        <p>The name, languages, genres and artists you chose, your likes, playlists, listening history (what you play, for how long, and what you skip), what was found out about songs you looked at, recent searches, settings, last queue, opened lyrics, and the names and folders of your music files. They are in AuraMusic’s own folder in your Windows account. The app’s web view also keeps ordinary web data there, such as cached pictures.</p>
        <p>You can clear your history in Settings and your searches on the Search page. </p>
        <p>While the Mini Player is open and Clear Mini Player is on, AuraMusic reads the part of the screen behind that small window to draw its glass. The picture stays in memory, and is never saved or sent.</p>
        <p>Unless you turn it off, a backup is also written to the AuraMusic folder in your Documents. Downloaded songs are in the AuraMusic folder in your Music.</p>
      </Part>
      <Part title="Sent over the internet">
        <p><strong>YouTube and Google:</strong> what you search for, the pages you open, and the online songs you play. They receive your IP address, as any website does, and their player may store its own data. AuraMusic uses YouTube API Services: see the <Link to="https://www.youtube.com/t/terms">YouTube Terms of Service</Link> and the <Link to="https://policies.google.com/privacy">Google Privacy Policy</Link>.</p>
        <p><strong>LRCLIB, KuGou and Lyrics.ovh:</strong> a song’s title and artist, and to KuGou its length, when its lyrics are looked up, including for your own files. The next song’s lyrics are looked up a little early. KuGou and Lyrics.ovh are asked only when the ones before them have nothing better. You can turn each one off in Settings.</p>
        <p><strong>Wikipedia and MusicBrainz:</strong> a song’s title and artist when you scroll down in Now Playing to read about it.</p>
        <p><strong>Internet Archive:</strong> what you search for under Free Music or in Downloads, and the free music you play or download.</p>
        <p><strong>GitHub:</strong> a check for new versions a few times a day while the app is open. You can turn this off under Software Update.</p>
        <p>When a file has no cover, its title and artist are sent to YouTube Music to find one. Nothing else about your files leaves this PC.</p>
      </Part>
      <Part title="Analytics and advertising"><p>AuraMusic contains no analytics or advertising of its own, and sells no data.</p></Part>
      <Part title="Contact"><p><Link to="mailto:helloabhisheks25@gmail.com">helloabhisheks25@gmail.com</Link></p></Part>
    </>
  );
}

function Terms() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="detail">Updated {UPDATED}</p>
      <Part title="1. Acceptance"><p>By installing or using AuraMusic you agree to these terms, which are between you and its maintainer, Abhishek (@bh!shek). If you don’t agree, please don’t use the app.</p></Part>
      <Part title="2. What AuraMusic is"><p>An independent music player that runs on your device. It does not host a catalogue or distribute music. Searches, playback and downloads go from your device straight to other services, such as YouTube Music, the lyrics services and the Internet Archive.</p></Part>
      <Part title="3. Personal use"><p>You must be of legal age where you live, or have a parent’s or guardian’s consent. You may install and run AuraMusic on your own devices for personal, non-commercial use. This permission can be withdrawn and can’t be passed on.</p></Part>
      <Part title="4. Ownership"><p>AuraMusic’s source can be read in its public repository, but it has no open-source licence, and all rights are reserved by its author. Other parts belong to their owners and are listed under Acknowledgements. YouTube and Google are trademarks of Google LLC. AuraMusic is not affiliated with or endorsed by them.</p></Part>
      <Part title="5. Other services"><p>Songs, titles, artwork and lyrics come from other services, or from your own files. Using them through AuraMusic is subject to their terms, including the <Link to="https://www.youtube.com/t/terms">YouTube Terms of Service</Link>. They can change or stop at any time, and AuraMusic has no control over that.</p></Part>
      <Part title="6. Acceptable use"><p>Follow the law and the terms of those services. Don’t sell the app or its streams, infringe copyright, overload other services, or pass off changed copies as official ones.</p></Part>
      <Part title="7. Downloads"><p>Records in Downloads carry a Creative Commons licence, shown on each one. You may keep them for yourself. Before you share, change or sell one, read its licence, because many don’t allow all of that.</p></Part>
      <Part title="8. Copyright"><p>AuraMusic hosts no media, so a song has to be removed where it is published. If something in the AuraMusic project itself infringes your copyright, write to the address below with the work, where it appears, your contact details, and a signed statement that you act in good faith and for the owner.</p></Part>
      <Part title="9. No warranty"><p>AuraMusic is provided “as is” and “as available”, without warranties of any kind, as far as the law allows. It may contain errors, and online songs may stop working.</p></Part>
      <Part title="10. Liability"><p>As far as the law allows, the maintainer and contributors are not liable for any damages that come from using AuraMusic.</p></Part>
      <Part title="11. Changes"><p>The app and these terms may change or end at any time. Using AuraMusic after a change means you accept it. If one part of these terms can’t be enforced, the rest still applies.</p></Part>
      <Part title="12. Contact"><p><Link to="mailto:helloabhisheks25@gmail.com">helloabhisheks25@gmail.com</Link> or <Link to="https://github.com/helloabhishek2004/AuraMusic">the project on GitHub</Link></p></Part>
    </>
  );
}

const THANKS = [
  ['mpv', 'Plays the files on this PC', 'LGPL 2.1 or later', 'https://mpv.io'],
  ['LRCLIB', 'Lyrics', 'Community library', 'https://lrclib.net'],
  ['KuGou', 'Lyrics', 'Online service', 'https://www.kugou.com'],
  ['Lyrics.ovh', 'Lyrics', 'Online service', 'https://lyrics.ovh'],
  ['any_ascii', 'Lyrics in English letters', 'ISC', 'https://github.com/anyascii/anyascii'],
  ['Wikipedia', 'Stories about songs and artists', 'CC BY-SA 4.0', 'https://en.wikipedia.org'],
  ['MusicBrainz', 'Release dates and genres', 'CC0 and CC BY-NC-SA', 'https://musicbrainz.org'],
  ['Internet Archive', 'Free music', 'As shown on each record', 'https://archive.org/details/netlabels'],
  ['Framework7 Icons', 'Icons', 'MIT', 'https://framework7.io/icons/'],
  ['Inter', 'Typeface', 'SIL Open Font Licence', 'https://rsms.me/inter/'],
  ['freedesignmd', 'How the glass bends light, and its switches, sliders, menus and controls', 'MIT', 'https://freedesignmd.com/components'],
];

function Licences() {
  return (
    <>
      <h1>Acknowledgements</h1>
      <p className="detail">AuraMusic is built with Tauri, Rust and React, and with the work of these projects. Full licence texts are in THIRD-PARTY-NOTICES.md in the app’s folder.</p>
      <div className="box group">
        {THANKS.map(([name, what, licence, url]) => (
          <button type="button" role="link" key={name} className="setting link-row" onClick={() => run(openUrl(url))}>
            <span>{name}<small>{what}</small></span>
            <span className="quiet">{licence}</span>
            <Icon name="arrow_up_right" size={13} />
          </button>
        ))}
      </div>
    </>
  );
}

const PAGES: Record<InfoPage, () => ReactNode> = {
  creator: Creator,
  update: UpdatePage,
  help: Help,
  health: LibraryHealth,
  shortcuts: Shortcuts,
  privacy: Privacy,
  terms: Terms,
  licences: Licences,
};

export function InfoPages({ page }: { page: InfoPage }) {
  const Page = PAGES[page];
  return <div className="settings"><Page /></div>;
}
