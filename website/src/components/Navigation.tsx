import React, { useState, useEffect } from 'react';
import { AuraLogo } from './AuraLogo';
import { Download, Menu, ArrowUpRight } from 'lucide-react';
import { Sheet } from 'glisse';
import { GlassLink } from './GlassLink';
import { GithubIcon } from './GithubIcon';
import GlassSurface from './GlassSurface';
import DecryptedText from './DecryptedText';
import { SpecularButton } from './SpecularButton';
import { AuraChip } from './AuraChip';
import { motion } from 'framer-motion';
import { fetchLatestRelease, FALLBACK_RELEASE } from '../lib/release';
import { ShareButton } from './ShareButton';
import { trackGithubVisit, trackPageRedirect, trackDownload } from '../lib/analytics';

export type IntroStage =
  | 'initial'
  | 'glowing'
  | 'title'
  | 'titleFading'
  | 'morphing'
  | 'settled';

const VALID_STAGES: IntroStage[] = [
  'initial',
  'glowing',
  'title',
  'titleFading',
  'morphing',
  'settled',
];

interface NavigationProps {
  activeSection: string;
  onIntroStageChange?: (stage: IntroStage) => void;
}

function getInitialIntroStage(): IntroStage {
  if (typeof window === 'undefined') return 'initial';
  const params = new URLSearchParams(window.location.search);
  const forcedStage = params.get('introStage') as IntroStage | null;
  if (forcedStage && VALID_STAGES.includes(forcedStage)) {
    return forcedStage;
  }
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isAutostart = params.get('autostart') === '1';
  return prefersReducedMotion || isAutostart || !!window.location.hash ? 'settled' : 'initial';
}

export const Navigation: React.FC<NavigationProps> = ({ activeSection, onIntroStageChange }) => {
  const [introStage, setIntroStage] = useState<IntroStage>('initial');
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [release, setRelease] = useState(FALLBACK_RELEASE);

  useEffect(() => {
    fetchLatestRelease().then(setRelease);
    const desktop = matchMedia('(min-width: 1100px)');
    const close = () => setMobileMenuOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  useEffect(() => {
    onIntroStageChange?.(introStage);
  }, [introStage, onIntroStageChange]);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });

    const params = new URLSearchParams(window.location.search);
    const start = getInitialIntroStage();
    if (start !== 'initial') setIntroStage(start);
    if (start === 'settled' || VALID_STAGES.includes(params.get('introStage') as IntroStage)) {
      return () => {
        window.removeEventListener('scroll', handleScroll);
      };
    }

    // Exact 5-step visual sequence:
    // 1. 'initial'     (0ms - 500ms):    Purple gradient background comes first.
    // 2. 'glowing'     (500ms - 1500ms):  Logo appears with smooth fade-in.
    // 3. 'title'       (1500ms - 3600ms): "AuraMusic" title appears with DecryptedText effect.
    // 4. 'titleFading' (3600ms - 4300ms): "AuraMusic" title fades out first while purple BG & logo hold.
    // 5. 'morphing'    (4300ms - 5200ms): Purple BG fades out along with the logo morph-animating into navbar.
    // 6. 'settled'     (5200ms+):         Splash overlay unmounts.
    const t1 = setTimeout(() => setIntroStage('glowing'), 500);
    const t2 = setTimeout(() => setIntroStage('title'), 1500);
    const t3 = setTimeout(() => setIntroStage('titleFading'), 3600);
    const t4 = setTimeout(() => setIntroStage('morphing'), 4300);
    const t5 = setTimeout(() => setIntroStage('settled'), 5200);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
      clearTimeout(t5);
      window.removeEventListener('scroll', handleScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navLinks = [
    { label: 'Features', href: '#features' },
    { label: 'Architecture', href: '#architecture' },
    { label: 'Showcase', href: '#showcase' },
    { label: 'FAQ', href: '#faq' },
  ];

  const isTitleMounted =
    introStage === 'title' || introStage === 'titleFading' || introStage === 'morphing';
  const isTitleVisible = introStage === 'title';

  return (
    <>
      {/* Cinematic Purple Gradient + Logo + Title Intro Splash Overlay */}
      {introStage !== 'settled' && (
        <div
          className="intro-splash fixed inset-0 z-[100] pointer-events-none flex items-center justify-center"
          aria-hidden="true"
        >
          {/* Step 1 & Step 5: Purple backdrop stays at 100% until 'morphing', then fades out with logo morph */}
          <div
            className={`intro-splash__backdrop ${
              introStage === 'morphing' ? 'intro-splash__backdrop--leaving' : ''
            }`}
          />
          <div className="intro-scene relative z-10 flex flex-col items-center justify-center">
            {/* Step 2 & Step 5: Logo fades in at 'glowing', holds during 'title' & 'titleFading', morphs at 'morphing' */}
            <div
              className={`intro-mark transition-all duration-[800ms] cubic-bezier(0.16,1,0.3,1) ${
                introStage === 'initial'
                  ? 'scale-90 opacity-0 translate-y-2'
                  : introStage === 'glowing' ||
                    introStage === 'title' ||
                    introStage === 'titleFading'
                  ? 'scale-100 opacity-100 translate-y-0'
                  : 'scale-[0.22] -translate-x-[min(41vw,470px)] -translate-y-[calc(50vh-44px)] opacity-100'
              }`}
            >
              <AuraLogo size={118} className="text-[#F8F0FF]" />
            </div>

            {/* Step 3 & Step 4: Fixed-height title slot so logo never jumps; appears at 'title', fades out at 'titleFading' */}
            <div
              className={`intro-title mt-6 min-h-[56px] flex items-center justify-center transition-all duration-[500ms] ease-out ${
                isTitleVisible
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 -translate-y-1.5'
              }`}
            >
              {isTitleMounted && (
                <DecryptedText
                  text="AuraMusic"
                  speed={45}
                  className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight text-[#F8F0FF]"
                  encryptedClassName="text-[#DAB9FF]/55"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Glass Navigation Bar */}
      <header
        className={`site-head fixed top-5 md:top-6 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-[1080px] transition-all duration-700 ${
          introStage !== 'morphing' && introStage !== 'settled'
            ? 'opacity-0 -translate-y-6 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <GlassSurface
          width="100%"
          height="auto"
          borderRadius={999}
          backgroundOpacity={scrolled ? 0.2 : 0.08}
          saturation={1.45}
          blur={10}
          className={`transition-all duration-300 ${
            scrolled
              ? 'shadow-[0_20px_40px_-15px_rgba(0,0,0,0.85)]'
              : 'shadow-[0_12px_30px_-10px_rgba(0,0,0,0.7)]'
          }`}
        >
          <nav
            className="w-full px-3 sm:px-5 py-2 sm:py-2.5 flex items-center justify-between"
            aria-label="Main Navigation"
          >
            {/* Brand Mark with Aura SVG */}
            <a
              href="#hero"
              className="flex items-center gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BF5AF2]/50 rounded-full pr-2"
            >
              <AuraLogo
                size={28}
                glow
                className="text-white group-hover:text-[#DAB9FF] transition-colors duration-300"
              />
              <span className="font-display font-bold text-base tracking-tight text-white/95 group-hover:text-white transition-colors">
                AuraMusic
              </span>
              <span className="hidden sm:inline-flex"><AuraChip size="xs" variant="default" label={release.version} className="!bg-white/[0.05]" /></span>
            </a>

            {/* Desktop Navigation Links (iOS-inspired pill highlight) */}
            <div className="hidden min-[1100px]:flex items-center gap-1">
              {navLinks.map((link) => {
                const isActive = activeSection === link.href.replace('#', '');
                return (
                  <a
                    key={link.label}
                    aria-current={isActive ? 'location' : undefined}
                    href={link.href}
                    onClick={() => trackPageRedirect(link.href, 'internal_nav')}
                    className={`relative px-4 py-1.5 text-xs font-medium tracking-tight transition-colors duration-200 rounded-full select-none ${
                      isActive
                        ? 'text-white font-semibold'
                        : 'text-white/65 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    {/* iOS-inspired Animated Active Pill */}
                    {isActive && (
                      <motion.span
                        layoutId="navActivePill"
                        className="absolute inset-0 rounded-full bg-white/[0.08] border border-white/[0.12] shadow-[0_2px_10px_rgba(0,0,0,0.3)] -z-10"
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      />
                    )}
                    {link.label}
                  </a>
                );
              })}
            </div>

            {/* Right Action Cluster */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {/* Share Button */}
              <span className="hidden min-[1100px]:inline-flex"><ShareButton variant="pill" /></span>

              {/* GitHub Link */}
              <a
                href="https://github.com/helloabhishek2004/AuraMusic"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackGithubVisit('navbar')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white/70 hover:text-white transition-all duration-200 rounded-full hover:bg-white/[0.05] active:scale-[0.97]"
                title="AuraMusic on GitHub"
              >
                <GithubIcon size={14} />
                <span>GitHub</span>
                <ArrowUpRight
                  size={12}
                  className="opacity-60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                />
              </a>

              {/* Primary Action Button: [ Get Aura ] -> Direct APK Download */}
              <SpecularButton
                href={release.apkUrl}
                download={release.apkName}
                onClick={() => trackDownload(release.version, release.apkName, 'navbar')}
                size="sm"
                radius={999}
                tint="#BF5AF2"
                tintOpacity={0.85}
                lineColor="#ffffff"
                baseColor="#9B38DA"
                intensity={1.0}
                proximity={110}
                followMouse
                autoAnimate={false}
                className="shadow-[0_4px_20px_-3px_rgba(191,90,242,0.5)] active:scale-[0.97] transition-transform duration-150 cursor-pointer"
                title={`Download Standalone APK (${release.apkSize})`}
              >
                <Download size={13} strokeWidth={1.8} />
                <span className="hidden sm:inline">Get Aura ({release.version})</span>
                <span className="sm:hidden">Get Aura</span>
              </SpecularButton>

              <button type="button" className="open-menu grid size-11 place-items-center rounded-full text-white/80 hover:bg-white/10 min-[1100px]:hidden"
                aria-label="Toggle navigation menu" aria-haspopup="dialog" aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen(true)}>
                <Menu size={18} />
              </button>
            </div>
          </nav>
        </GlassSurface>
      </header>
      <Sheet data-theme="dark" title="AuraMusic" closeButton open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <nav aria-label="Mobile" className="flex flex-col gap-2">
              {navLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    trackPageRedirect(link.href, 'internal_nav');
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-white/80 hover:text-white hover:bg-white/[0.06] transition-colors flex items-center justify-between"
                >
                  <span>{link.label}</span>
                  <ArrowUpRight size={13} className="text-[#DAB9FF]" />
                </a>
              ))}
              <div className="h-[1px] bg-white/[0.08] my-1" />

              {/* Mobile Share Action */}
              <div className="px-1 py-1">
                <ShareButton
                  variant="pill"
                  className="w-full justify-center py-2 text-sm"
                  label="Share AuraMusic"
                />
              </div>

              <a
                href="https://github.com/helloabhishek2004/AuraMusic"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setMobileMenuOpen(false);
                  trackGithubVisit('mobile_nav');
                }}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-white/80 hover:text-white hover:bg-white/[0.06] transition-colors flex items-center gap-2"
              >
                <GithubIcon size={15} />
                <span>GitHub Repository</span>
                <ArrowUpRight size={13} className="ml-auto opacity-50" />
              </a>
              <GlassLink href="/download" primary onClick={() => setMobileMenuOpen(false)}>
                <Download size={15} /> Download &amp; install
              </GlassLink>
        </nav>
      </Sheet>
    </>
  );
};
