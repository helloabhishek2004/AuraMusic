import type { ReactNode } from 'react';
import { AuraLogo } from './AuraLogo';

const linkClass = 'font-semibold text-[#DAB9FF] underline underline-offset-4';

export function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className={linkClass}>{children}</a>;
}

export const proseClass = 'space-y-5 text-base leading-relaxed text-white/80 [&_h2]:pt-4 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-white [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5';

/** The frame around every page except the first one and the legal ones. */
export function GuidePage({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  const width = wide ? 'max-w-5xl' : 'max-w-3xl';
  return (
    <div className="min-h-screen bg-[#07070C] px-5 py-10 text-white sm:px-6 sm:py-16">
      <header className={`mx-auto flex ${width} items-center gap-3 border-b border-white/15 pb-6`}>
        <AuraLogo size={28} className="text-white" />
        <Link href="/">AuraMusic</Link>
      </header>
      <main data-guide className={`mx-auto ${width} py-10 sm:py-16`}>
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
        {children}
      </main>
      <footer className={`mx-auto ${width} border-t border-white/15 pt-6 text-sm`}>
        <nav aria-label="AuraMusic resources" className="flex flex-wrap gap-5">
          <Link href="/features">Features</Link>
          <Link href="/download">Download</Link>
          <Link href="/faq">FAQ</Link>
          <Link href="/offline-music-player">Offline player</Link>
          <Link href="/flac-player">FLAC on Android</Link>
          <Link href="/synced-lyrics">Synced lyrics</Link>
          <Link href="/github">GitHub</Link>
          <button type="button" data-analytics-settings>Analytics settings</button>
          <Link href="/philosophy">Philosophy</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
