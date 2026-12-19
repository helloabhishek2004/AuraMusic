import React, { useState } from 'react';
import { Mic2, Music2, Search as SearchIcon } from 'lucide-react';
import { SegmentedControl } from 'glisse';
import { gtagSafe } from '../lib/analytics';
import { motion, AnimatePresence } from 'framer-motion';
import BlurText from './BlurText';
import AnimatedContent from './AnimatedContent';
import { ShowcasePlayerScreen } from './ShowcasePlayerScreen';
import { ShowcaseLyricsScreen } from './ShowcaseLyricsScreen';
import { ShowcaseSearchScreen } from './ShowcaseSearchScreen';

type ShowcaseTab = 'player' | 'lyrics' | 'search';

interface TabItem {
  id: ShowcaseTab;
  label: string;
  icon: React.ReactNode;
}

const TABS: TabItem[] = [
  { id: 'player', label: 'Now Playing', icon: <Music2 size={13} strokeWidth={1.8} /> },
  { id: 'lyrics', label: 'Synced Lyrics', icon: <Mic2 size={13} strokeWidth={1.8} /> },
  { id: 'search', label: 'Smart Discovery', icon: <SearchIcon size={13} strokeWidth={1.8} /> },
];

const segments = TABS.map(({ id, label, icon }) => ({
  value: id,
  label: (
    <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs">
      <span className="hidden sm:inline">{icon}</span>
      {label}
    </span>
  ),
}));

export const ShowcaseGallery: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('player');
  function select(tab: ShowcaseTab) {
    setActiveTab(tab);
    gtagSafe('event', 'preview_select', { screen: tab });
  }

  return (
    <section id="showcase" className="relative py-16 sm:py-24 md:py-28 px-3 sm:px-6 md:px-12 max-w-[1440px] mx-auto">

      {/* ── Section Title ── */}
      <AnimatedContent
        distance={60}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={4}
        stagger={0.08}
        threshold={0.1}
        className="flex flex-col items-center text-center mb-8 sm:mb-14 max-w-2xl mx-auto"
      >
        <BlurText
          text="Liquid Glass in motion."
          as="h2"
          className="font-display font-extrabold text-2xl sm:text-4xl md:text-5xl lg:text-6xl tracking-tight text-white leading-[1.12] text-center justify-center"
          scrollDriven
          direction="bottom"
        />
        <p className="mt-3 sm:mt-4 text-sm sm:text-base md:text-lg text-white/65 font-normal leading-relaxed">
          Try the interface with a sample track. Switch screens to see how lyrics follow a song or how search groups artists, albums and tracks.
        </p>

        <SegmentedControl
          data-theme="dark"
          className="aura-tabs mt-6 sm:mt-8"
          aria-label="Interface showcase"
          size="lg"
          items={segments}
          value={activeTab}
          onValueChange={value => select(value as ShowcaseTab)}
        />
      </AnimatedContent>

      {/* ── Main Showcase Stage ── */}
      <div className="relative rounded-[28px] sm:rounded-[40px] bg-[#0A0912]/80 border border-white/[0.08] p-4 sm:p-10 md:p-16 overflow-hidden flex flex-col lg:flex-row items-center justify-between gap-8 sm:gap-12 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.9)]">

        {/* Soft atmospheric glow inside showcase */}
        <div
          className="absolute -top-[10%] left-[20%] w-[320px] sm:w-[600px] h-[320px] sm:h-[600px] rounded-full opacity-20 blur-[60px] sm:blur-[130px] pointer-events-none"
          style={{ background: 'radial-gradient(circle, #BF5AF2 0%, #46F5E0 50%, transparent 75%)' }}
        />

        {/* Left Side: Editorial Design System Notes (Order 2 on mobile, Order 1 on desktop) */}
        <AnimatedContent
          distance={70}
          direction="horizontal"
          reverse
          duration={0.85}
          ease="power3.out"
          blur={4}
          stagger={0.09}
          threshold={0.1}
          className="lg:w-1/2 flex flex-col items-start text-left z-10 order-2 lg:order-1"
        >
          <h3 className="font-display font-bold text-2xl sm:text-4xl text-white tracking-tight mb-4 sm:mb-6">
            Inside the player
          </h3>

          <div className="space-y-4 sm:space-y-6 text-sm text-white/70 leading-relaxed font-body">
            <div className="rounded-2xl p-4 sm:p-5 bg-white/[0.03] border border-white/[0.06] hover:border-white/[0.12] transition-colors">
              <h4 className="font-display font-semibold text-white text-base mb-1.5 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#BF5AF2]" />
                Now Playing
              </h4>
              <p>
                Try the controls and see how the player uses colours from the album artwork. This is an interactive preview.
              </p>
            </div>

            <div className="rounded-2xl p-4 sm:p-5 bg-white/[0.03] border border-white/[0.06] hover:border-white/[0.12] transition-colors">
              <h4 className="font-display font-semibold text-white text-base mb-1.5 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#46F5E0]" />
                Synced lyrics
              </h4>
              <p>
                Open the lyrics view to follow a song line by line. Tap a line to move through the preview.
              </p>
            </div>

            <div className="rounded-2xl p-4 sm:p-5 bg-white/[0.03] border border-white/[0.06] hover:border-white/[0.12] transition-colors">
              <h4 className="font-display font-semibold text-white text-base mb-1.5 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#DAB9FF]" />
                Smart discovery
              </h4>
              <p>
                Explore the sample search results. Filter by tracks, artists or albums to narrow the list.
              </p>
            </div>
          </div>
        </AnimatedContent>

        {/* Right Side: Android App Frame Visual (Order 1 on mobile, Order 2 on desktop) */}
        <AnimatedContent
          distance={80}
          direction="vertical"
          duration={0.9}
          delay={0.1}
          ease="power3.out"
          scale={0.94}
          blur={6}
          threshold={0.1}
          className="lg:w-1/2 flex justify-center z-10 w-full order-1 lg:order-2"
        >
          <div className="relative w-full max-w-[310px] sm:max-w-[360px] rounded-[38px] sm:rounded-[48px] p-2.5 sm:p-3 bg-gradient-to-b from-white/20 via-white/5 to-white/15 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]">

            {/* Outer Bezel Frame */}
            <div className="relative rounded-[40px] bg-[#07070C] overflow-hidden border border-white/10 shadow-2xl">

              {/* Device Camera Punch Hole / Status Island */}
              <div className="absolute top-3 left-1/2 -translate-x-1/2 w-24 h-4 rounded-full bg-black/85 border border-white/10 z-40 flex items-center justify-center pointer-events-none">
                <div className="w-2.5 h-2.5 rounded-full bg-neutral-900 border border-neutral-700" />
              </div>

              {/* High-Fidelity Phone Screen Container */}
              <div className="w-full aspect-[9/19.5] bg-[#07070C] select-none relative overflow-hidden rounded-[36px]">
                <AnimatePresence mode="wait">
                  {activeTab === 'player' && (
                    <motion.div
                      key="player"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.03 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 w-full h-full overflow-hidden"
                    >
                      <ShowcasePlayerScreen onLyricsClick={() => select('lyrics')} />
                    </motion.div>
                  )}

                  {activeTab === 'lyrics' && (
                    <motion.div
                      key="lyrics"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.03 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 w-full h-full overflow-hidden"
                    >
                      <ShowcaseLyricsScreen back={() => select('player')} />
                    </motion.div>
                  )}

                  {activeTab === 'search' && (
                    <motion.div
                      key="search"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.03 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 w-full h-full overflow-hidden"
                    >
                      <ShowcaseSearchScreen onPlay={() => select('player')} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Glowing Accent Shadow Under Phone */}
            <div
              className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-3/4 h-12 rounded-full opacity-40 blur-2xl pointer-events-none"
              style={{ background: 'radial-gradient(circle, #BF5AF2 0%, #46F5E0 70%, transparent 100%)' }}
            />
          </div>
        </AnimatedContent>

      </div>
    </section>
  );
};

export default ShowcaseGallery;
