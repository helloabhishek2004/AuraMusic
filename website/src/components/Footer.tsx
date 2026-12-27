import { ArrowUp, Coffee } from 'lucide-react';
import AnimatedContent from './AnimatedContent';
import React from 'react';
import { trackGithubVisit, trackPageRedirect, trackSocialVisit } from '../lib/analytics';
import { STUDIO_URL } from '../lib/seo';
import { AuraIconButton } from './AuraIconButton';
import { AuraLogo } from './AuraLogo';
import { GithubIcon } from './GithubIcon';
import { ShareButton } from './ShareButton';

export const Footer: React.FC = () => {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="relative z-20 pt-16 sm:pt-32 pb-12 sm:pb-16 px-4 sm:px-6 overflow-hidden">

      {/* ── Nebula Dissolving Into Deep Darkness Void ── */}
      <div
        className="absolute top-0 left-1/2 -translate-x-1/2 w-[90vw] sm:w-[80vw] max-w-[1000px] h-[200px] sm:h-[260px] rounded-full opacity-20 blur-[60px] sm:blur-[130px] pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at top, #BF5AF2 0%, #46F5E0 40%, transparent 80%)',
        }}
      />

      {/* Atmospheric Soft Divider */}
      <div className="max-w-[1200px] mx-auto h-[1px] bg-gradient-to-r from-transparent via-white/[0.12] to-transparent mb-12 sm:mb-20" />

      <AnimatedContent
        distance={50}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={4}
        stagger={0.07}
        threshold={0.05}
        className="max-w-[1200px] mx-auto flex flex-col items-center text-center"
      >

        {/* Luminous Brand Emblem with Subtle Glow */}
        <div className="mb-4 sm:mb-6">
          <AuraLogo size={40} glow className="text-white" />
        </div>

        {/* Final Poetic Statement */}
        <p className="text-[11px] sm:text-xs font-mono tracking-[0.25em] uppercase text-[#DAB9FF]/60 mb-2">
          Keep listening.
        </p>
        <h3 className="font-display font-extrabold text-xl sm:text-3xl text-white tracking-tight">
          AuraMusic — music, in its element.
        </h3>

        {/* Minimalist Nav Links Grid with Generous Whitespace (No Cards) */}
        <div className="mt-8 sm:mt-12 flex flex-wrap justify-center gap-x-5 sm:gap-x-10 gap-y-2.5 sm:gap-y-4 text-xs sm:text-sm font-medium text-white/60">
          <a href="/features" className="hover:text-white transition-colors">Features</a>
          <a href="#experience" onClick={() => trackPageRedirect('#experience', 'internal_nav')} className="hover:text-white transition-colors">Experience</a>
          <a href="#architecture" onClick={() => trackPageRedirect('#architecture', 'internal_nav')} className="hover:text-white transition-colors">Architecture</a>
          <a href="#showcase" onClick={() => trackPageRedirect('#showcase', 'internal_nav')} className="hover:text-white transition-colors">Showcase</a>
          <a href="/faq" className="hover:text-white">FAQ</a>
          <a href="/offline-music-player" className="hover:text-white">Offline player</a>
          <a href="/flac-player" className="hover:text-white">FLAC on Android</a>
          <a href="/synced-lyrics" className="hover:text-white">Synced lyrics</a>
          <a href="/github" className="hover:text-white">Source code</a>
          <a href="/download" className="hover:text-white transition-colors">Download</a>
          <a href="/philosophy" className="hover:text-white transition-colors">Philosophy</a>
          <a href="/contact" className="hover:text-white transition-colors">Contact</a>
          <a href="/privacy" className="text-[#DAB9FF] hover:text-white">Privacy Policy</a>
          <a href="/terms" className="text-[#DAB9FF] hover:text-white">Terms of Service</a>
          <button type="button" className="hover:text-white" data-analytics-settings>Analytics settings</button>
          <a
            href="https://github.com/helloabhishek2004/AuraMusic"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackGithubVisit('footer_links')}
            className="hover:text-white transition-colors"
          >
            GitHub
          </a>
          <a
            href="https://github.com/helloabhishek2004/AuraMusic/releases"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackGithubVisit('footer_releases', 'https://github.com/helloabhishek2004/AuraMusic/releases')}
            className="hover:text-white transition-colors"
          >
            Releases
          </a>
          <a
            href={STUDIO_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackSocialVisit('studio', STUDIO_URL, 'footer')}
            className="hover:text-white transition-colors"
          >
            Manjadikuru Studio
          </a>
        </div>

        {/* Legal & Source Disclaimer */}
        <div className="mt-14 max-w-xl text-xs text-white/65 leading-relaxed font-body">
          AuraMusic is an independent source-available personal project developed by Abhishek (@helloabhishek2004) for personal study, technical research, and experimentation with modern Android audio architecture. AuraMusic does not host, store, or distribute copyrighted media files.
        </div>

        {/* Bottom Bar: Copyright & Back to Top */}
        <div className="mt-12 pt-8 w-full border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-white/65">
          <div>
            © 2026 Abhishek (@helloabhishek2004). Source-available on GitHub.
          </div>

          <div className="flex items-center gap-4 sm:gap-6">
            <ShareButton variant="pill" label="Share" className="!py-1" />
            <a
              href="https://github.com/helloabhishek2004/AuraMusic"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackGithubVisit('footer_bottom')}
              className="hover:text-white transition-colors flex items-center gap-1.5"
            >
              <GithubIcon size={14} />
              <span>GitHub</span>
            </a>
            <a
              href="https://buymeacoffee.com/helloabhisy"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackSocialVisit('buymeacoffee', 'https://buymeacoffee.com/helloabhisy', 'footer_bottom')}
              className="hover:text-white transition-colors flex items-center gap-1.5"
            >
              <Coffee size={14} />
              <span>Buy me a coffee</span>
            </a>
            <AuraIconButton
              onClick={scrollToTop}
              size="sm"
              variant="glass"
              icon={<ArrowUp size={15} strokeWidth={1.8} />}
              aria-label="Back to top"
              title="Back to top"
            />
          </div>
        </div>

      </AnimatedContent>
    </footer>
  );
};
