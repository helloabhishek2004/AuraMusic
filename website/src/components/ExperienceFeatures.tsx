import React from 'react';
import { Cpu, ShieldCheck, Waves, Mic2, Sliders, Zap } from 'lucide-react';
import MagicBento from './MagicBento';
import BlurText from './BlurText';
import AnimatedContent from './AnimatedContent';
import { AuraChip } from './AuraChip';

const features = [
  ['Local library', 'Give AuraMusic access to your audio files and browse your MP3, FLAC, AAC and WAV collection by song or folder.'],
  ['Offline listening', 'Save supported tracks while you have a connection. Once the download finishes, you can play them in airplane mode.'],
  ['Synced lyrics', 'Follow each line as the song plays. Lyrics you’ve already opened are cached on your phone.'],
  ['One queue', 'Put a local track after a streamed song, rearrange what plays next or save a playlist for later.'],
  ['Playback controls', 'Skip from your lock screen, use your Bluetooth headset or set a sleep timer before bed.'],
];

export const ExperienceFeatures: React.FC = () => {
  return (
    <section id="experience" className="relative py-16 sm:py-24 md:py-28 px-3 sm:px-6 md:px-12 max-w-[1440px] mx-auto">

      {/* ── Section Atmospheric Anchor ── */}
      <AnimatedContent
        distance={60}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={4}
        stagger={0.08}
        threshold={0.1}
        className="flex flex-col items-start mb-10 sm:mb-16 md:mb-24 max-w-3xl"
      >
        <h2 className="font-display font-extrabold text-2xl sm:text-4xl md:text-5xl lg:text-6xl tracking-tight leading-[1.12]">
          <BlurText
            text="Your music library."
            as="span"
            className="block text-white"
            scrollDriven
            direction="bottom"
          />
          <BlurText
            text="Online and offline."
            as="span"
            className="block text-white/45 mt-0.5 sm:mt-1"
            scrollDriven
            direction="bottom"
          />
        </h2>
        <p className="mt-4 sm:mt-5 text-sm sm:text-base md:text-lg text-white/65 font-normal leading-relaxed max-w-2xl">
          Use AuraMusic as an <a className="underline underline-offset-4" href="/offline-music-player">offline music player</a> for your own files, a <a className="underline underline-offset-4" href="/flac-player">FLAC player</a> or a player with <a className="underline underline-offset-4" href="/synced-lyrics">synced lyrics</a>. You can also stream songs when you’re online.
        </p>
      </AnimatedContent>

      {/* ── Asymmetric Bento Matrix (Tonal Shifts & Soft Occlusion, No Hard 1px Borders Everywhere) ── */}
      <MagicBento>
        <AnimatedContent
          distance={85}
          direction="vertical"
          duration={0.85}
          ease="power3.out"
          blur={6}
          scale={0.96}
          stagger={0.1}
          threshold={0.08}
          className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 lg:gap-8"
        >

        {/* Feature 1: Direct On-Device Stream Resolution (7 cols) */}
        <div className="magic-bento-card md:col-span-7 rounded-[24px] sm:rounded-[32px] p-5 sm:p-8 md:p-10 bg-[#0C0B14]/70 border border-white/[0.07] backdrop-blur-xl relative overflow-hidden group hover:border-white/[0.14] transition-all duration-500 flex flex-col justify-between">
          <div
            className="absolute top-0 right-0 w-[350px] h-[350px] rounded-full opacity-20 blur-3xl pointer-events-none group-hover:opacity-30 transition-opacity"
            style={{ background: 'radial-gradient(circle, #46F5E0 0%, transparent 70%)' }}
          />
          <div>
            <div className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-[#46F5E0] mb-5 shadow-inner">
              <Zap size={22} strokeWidth={1.8} />
            </div>
            <div className="mb-3">
              <AuraChip
                size="xs"
                variant="aqua"
                label="On your device"
              />
            </div>
            <h3 className="font-display font-bold text-2xl sm:text-3xl text-white tracking-tight mb-4">
              {features[0][0]}
            </h3>
            <p className="text-white/70 text-sm sm:text-base leading-relaxed max-w-xl">
              {features[0][1]}
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-white/[0.06] flex flex-wrap items-center gap-3">
            <AuraChip
              size="xs"
              variant="neutral"
              icon={<ShieldCheck size={13} strokeWidth={1.8} className="text-[#46F5E0]" />}
              label="Local Library"
            />
            <AuraChip
              size="xs"
              variant="neutral"
              label="MP3, FLAC, AAC, WAV"
            />
          </div>
        </div>

        {/* Feature 2: AndroidX Media3 Core (5 cols) */}
        <div className="magic-bento-card md:col-span-5 rounded-[24px] sm:rounded-[32px] p-5 sm:p-8 md:p-10 bg-[#0E0D18]/70 border border-white/[0.07] backdrop-blur-xl relative overflow-hidden group hover:border-white/[0.14] transition-all duration-500 flex flex-col justify-between">
          <div
            className="absolute bottom-0 right-0 w-[240px] sm:w-[280px] h-[240px] sm:h-[280px] rounded-full opacity-20 blur-3xl pointer-events-none group-hover:opacity-30 transition-opacity"
            style={{ background: 'radial-gradient(circle, #BF5AF2 0%, transparent 70%)' }}
          />
          <div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-[#BF5AF2] mb-4 sm:mb-5 shadow-inner">
              <Cpu size={20} strokeWidth={1.8} />
            </div>
            <div className="mb-3">
              <AuraChip
                size="xs"
                variant="violet"
                label="Offline playback"
              />
            </div>
            <h3 className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-white tracking-tight mb-3 sm:mb-4">
              {features[1][0]}
            </h3>
            <p className="text-white/70 text-sm sm:text-base leading-relaxed">
              {features[1][1]}
            </p>
          </div>

          <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t border-white/[0.06] flex items-center gap-3">
            <AuraChip
              size="xs"
              variant="neutral"
              pulseDot="#BF5AF2"
              label="AndroidX Media3"
            />
          </div>
        </div>

        {/* Feature 3: Vibe-Aware Dynamic Queue (4 cols) */}
        <div className="magic-bento-card md:col-span-4 rounded-[24px] sm:rounded-[32px] p-5 sm:p-8 bg-[#0D0C16]/70 border border-white/[0.07] backdrop-blur-xl relative overflow-hidden group hover:border-white/[0.14] transition-all duration-500 flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-[#DAB9FF] mb-4 sm:mb-5 shadow-inner">
              <Waves size={20} strokeWidth={1.8} />
            </div>
            <div className="mb-2.5">
              <AuraChip
                size="xs"
                variant="lavender"
                label="Playlists"
              />
            </div>
            <h3 className="font-display font-bold text-lg sm:text-xl md:text-2xl text-white tracking-tight mb-2 sm:mb-3">
              {features[3][0]}
            </h3>
            <p className="text-white/70 text-sm leading-relaxed">
              {features[3][1]}
            </p>
          </div>

          <div className="mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/[0.06]">
            <AuraChip
              size="xs"
              variant="neutral"
              label="Local and streamed tracks"
            />
          </div>
        </div>

        {/* Feature 4: Multi-Provider Synced Lyrics (4 cols) */}
        <div className="magic-bento-card md:col-span-4 rounded-[24px] sm:rounded-[32px] p-5 sm:p-8 bg-[#0C0B14]/70 border border-white/[0.07] backdrop-blur-xl relative overflow-hidden group hover:border-white/[0.14] transition-all duration-500 flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-[#46F5E0] mb-4 sm:mb-5 shadow-inner">
              <Mic2 size={20} strokeWidth={1.8} />
            </div>
            <div className="mb-2.5">
              <AuraChip
                size="xs"
                variant="aqua"
                label="Lyrics"
              />
            </div>
            <h3 className="font-display font-bold text-lg sm:text-xl md:text-2xl text-white tracking-tight mb-2 sm:mb-3">
              {features[2][0]}
            </h3>
            <p className="text-white/70 text-sm leading-relaxed">
              {features[2][1]}
            </p>
          </div>

          <div className="mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/[0.06]">
            <AuraChip
              size="xs"
              variant="neutral"
              label="LRCLIB + KuGou Engine"
            />
          </div>
        </div>

        {/* Feature 5: Local-First Room SQLite & System EQ (4 cols) */}
        <div className="magic-bento-card md:col-span-4 rounded-[24px] sm:rounded-[32px] p-5 sm:p-8 bg-[#0E0D18]/70 border border-white/[0.07] backdrop-blur-xl relative overflow-hidden group hover:border-white/[0.14] transition-all duration-500 flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-[#BF5AF2] mb-4 sm:mb-5 shadow-inner">
              <Sliders size={20} strokeWidth={1.8} />
            </div>
            <div className="mb-2.5">
              <AuraChip
                size="xs"
                variant="violet"
                label="Android"
              />
            </div>
            <h3 className="font-display font-bold text-lg sm:text-xl md:text-2xl text-white tracking-tight mb-2 sm:mb-3">
              {features[4][0]}
            </h3>
            <p className="text-white/70 text-sm leading-relaxed">
              {features[4][1]}
            </p>
          </div>

          <div className="mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/[0.06]">
            <AuraChip
              size="xs"
              variant="neutral"
              label="System equalizer"
            />
          </div>
        </div>

        </AnimatedContent>
      </MagicBento>
    </section>
  );
};
