import { Cpu, Smartphone, HardDrive, CheckCircle2 } from 'lucide-react';
import { AuraChip } from './AuraChip';
import { lazy, Suspense, useState } from 'react';
import { trackSoundProfileChange } from '../lib/analytics';

import BlurText from './BlurText';
import AnimatedContent from './AnimatedContent';

const Wheel = lazy(() => import('./OptionWheel').then(m => ({ default: m.OptionWheel })));

export function ArchitectureEngine() {
  const [expanded, setExpanded] = useState(false);
  const [profile, setProfile] = useState('Ambient');

  return (
    <section id="architecture" className="relative py-16 sm:py-24 px-3 sm:px-6 md:px-12 max-w-[1440px] mx-auto">

      {/* ── Section Title ── */}
      <AnimatedContent
        distance={60}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={4}
        stagger={0.08}
        threshold={0.1}
        className="flex flex-col items-start mb-10 sm:mb-16 max-w-3xl"
      >
        <h2 className="font-display font-extrabold text-2xl sm:text-4xl md:text-5xl lg:text-6xl tracking-tight leading-[1.12]">
          <BlurText
            text="How AuraMusic works."
            as="span"
            className="block text-white"
            scrollDriven
            direction="bottom"
          />
          <BlurText
            text="Built for Android."
            as="span"
            className="block text-white/45 mt-0.5 sm:mt-1"
            scrollDriven
            direction="bottom"
          />
        </h2>
        <p className="mt-4 sm:mt-5 text-sm sm:text-base md:text-lg text-white/65 font-normal leading-relaxed max-w-2xl">
          Android’s Media3 ExoPlayer handles audio while you browse the React Native interface. A media session keeps playback controls available when you lock your phone.
        </p>
      </AnimatedContent>

      {/* ── Architectural Flow Stage ── */}
      <div className="rounded-[28px] sm:rounded-[36px] bg-[#0A0912]/80 border border-white/[0.08] p-4 sm:p-8 md:p-14 relative overflow-hidden backdrop-blur-2xl">

        {/* Soft background ambient gradient */}
        <div
          className="absolute -top-[20%] right-[10%] w-[500px] h-[500px] rounded-full opacity-15 blur-[120px] pointer-events-none"
          style={{ background: 'radial-gradient(circle, #46F5E0 0%, #BF5AF2 60%, transparent 80%)' }}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">

          {/* Left Diagram: Architectural Layers (7 cols) */}
          <AnimatedContent
            distance={70}
            direction="vertical"
            duration={0.8}
            ease="power3.out"
            blur={4}
            stagger={0.09}
            threshold={0.1}
            className="lg:col-span-7 space-y-4"
          >

            {/* Layer 1: Presentation Layer */}
            <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] relative group hover:border-[#DAB9FF]/30 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <AuraChip
                  size="xs"
                  variant="lavender"
                  icon={<Smartphone size={13} strokeWidth={1.8} />}
                  label="UI & Presentation Layer"
                />
                <AuraChip
                  size="xs"
                  variant="neutral"
                  label="React Native • Expo SDK 55"
                />
              </div>
              <p className="text-sm text-white/80 leading-relaxed font-body">
                Browse albums, search for tracks and follow lyrics in the React Native interface.
              </p>
            </div>

            {/* Connection Bridge Indicator */}
            <div className="flex items-center justify-center gap-2 py-1 text-xs font-mono text-white/60">
              <span className="h-4 w-[1px] bg-gradient-to-b from-white/20 to-white/5" />
              <span>Native Bridge & JSI Calls</span>
              <span className="h-4 w-[1px] bg-gradient-to-b from-white/20 to-white/5" />
            </div>

            {/* Layer 2: Kotlin Native Music Core */}
            <div className="rounded-2xl p-6 bg-gradient-to-r from-[#BF5AF2]/10 to-transparent border border-[#BF5AF2]/25 relative shadow-[0_10px_30px_rgba(191,90,242,0.1)]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <AuraChip
                  size="xs"
                  variant="violet"
                  icon={<Cpu size={13} strokeWidth={1.8} />}
                  label="Kotlin Native Core (AuraPlayer)"
                />
                <AuraChip
                  size="xs"
                  variant="violet"
                  pulseDot="#BF5AF2"
                  label="ANDROID OS THREAD"
                />
              </div>
              <p className="text-sm text-white/90 leading-relaxed font-body mb-4">
                AndroidX Media3 (ExoPlayer) pipeline handles low-latency audio buffering, system wake locks, hardware audio session routing, and Android MediaSessionCompat.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 text-[11px] font-mono text-white/70">
                <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
                  <span className="text-white/40 block text-[10px]">BUFFERING</span>
                  Adaptive Chunking
                </div>
                <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
                  <span className="text-white/40 block text-[10px]">RESOLVER</span>
                  InnerTube & VR Direct
                </div>
                <div className="p-2.5 rounded-xl bg-black/30 border border-white/5 col-span-2 sm:col-span-1">
                  <span className="text-white/40 block text-[10px]">SESSION ID</span>
                  Hardware Passthrough
                </div>
              </div>
            </div>

            {/* Connection Bridge Indicator */}
            <div className="flex items-center justify-center gap-2 py-1 text-xs font-mono text-white/60">
              <span className="h-4 w-[1px] bg-gradient-to-b from-white/20 to-white/5" />
              <span>SQLite Vector & DAO</span>
              <span className="h-4 w-[1px] bg-gradient-to-b from-white/20 to-white/5" />
            </div>

            {/* Layer 3: Persistence Layer */}
            <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] relative">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <AuraChip
                  size="xs"
                  variant="aqua"
                  icon={<HardDrive size={13} strokeWidth={1.8} />}
                  label="Local Storage & Room Database"
                />
                <AuraChip
                  size="xs"
                  variant="neutral"
                  label="Room SQLite • Scoped Storage"
                />
              </div>
              <p className="text-sm text-white/80 leading-relaxed font-body">
                Playlists, listening history and cached lyrics live in a Room database on your device. Search and streaming still need a network connection.
              </p>
            </div>

          </AnimatedContent>

          {/* Right Column: Comparative Metrics & Guarantees (5 cols) */}
          <AnimatedContent
            distance={70}
            direction="horizontal"
            duration={0.85}
            delay={0.12}
            ease="power3.out"
            blur={5}
            stagger={0.12}
            threshold={0.1}
            className="lg:col-span-5 flex flex-col gap-5"
          >
            <div className="rounded-3xl p-6 sm:p-8 bg-[#12101D]/70 border border-white/[0.09]">
              <h3 className="font-display font-bold text-xl text-white mb-4">
                Playback features
              </h3>

              <ul className="space-y-4 text-sm text-white/75 font-body">
                <li className="flex items-start gap-3">
                  <CheckCircle2 size={17} className="text-[#46F5E0] shrink-0 mt-0.5" />
                  <span>
                    Local playback works without an internet connection.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <CheckCircle2 size={17} className="text-[#46F5E0] shrink-0 mt-0.5" />
                  <span>
                    Seek from the lock screen and see what’s playing.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <CheckCircle2 size={17} className="text-[#46F5E0] shrink-0 mt-0.5" />
                  <span>
                    A foreground service keeps music playing when you switch apps.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <CheckCircle2 size={17} className="text-[#46F5E0] shrink-0 mt-0.5" />
                  <span>
                    Control playback from a Bluetooth headset.
                  </span>
                </li>
              </ul>
            </div>
            <div className="rounded-2xl p-5 bg-gradient-to-r from-white/[0.04] to-transparent border border-white/[0.06] flex flex-wrap gap-4 justify-between text-sm text-[#DAB9FF]">
              <a href="/github" className="underline underline-offset-4">Explore the code</a>
              <button className="2xl:hidden" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>Preview the sound profile wheel</button>
            </div>
        {expanded && <div className="2xl:hidden relative h-64 max-w-xs overflow-hidden">
          <Suspense fallback="Loading…"><Wheel onChange={(_, item) => {
            setProfile(item);
            trackSoundProfileChange(item);
          }} /></Suspense>
          <output className="absolute right-1 top-1/2">{profile}</output>
        </div>}
          </AnimatedContent>

        </div>

      </div>
    </section>
  );
};
