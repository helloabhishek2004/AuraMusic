import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, HelpCircle, ShieldCheck, Download, Music2, Smartphone, Mic2, Radio, Code2, Fingerprint, RefreshCw, Archive } from 'lucide-react';
import { questions } from '../lib/faq';
import BlurText from './BlurText';
import AnimatedContent from './AnimatedContent';
import { trackFaqToggle } from '../lib/analytics';

const icons = [HelpCircle, ShieldCheck, Download, Radio, Music2, Smartphone, Mic2, Code2, Fingerprint, RefreshCw, Archive];
const FAQS = questions.map(([question, answer], index) => {
  const Icon = icons[index] ?? HelpCircle;
  return { question, answer, icon: <Icon size={18} strokeWidth={1.8} /> };
});

export const FaqSection: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const toggleIndex = (index: number) => {
    const willOpen = openIndex !== index;
    trackFaqToggle(FAQS[index].question, willOpen);
    setOpenIndex(willOpen ? index : null);
  };

  return (
    <section id="faq" className="relative py-16 sm:py-24 px-3 sm:px-6 md:px-12 max-w-[1100px] mx-auto">
      {/* Background radial accent */}
      <div
        className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[300px] sm:w-[600px] h-[250px] sm:h-[350px] rounded-full opacity-15 blur-[80px] pointer-events-none"
        style={{ background: 'radial-gradient(circle, #BF5AF2 0%, #46F5E0 70%, transparent 85%)' }}
      />

      <AnimatedContent
        distance={60}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={4}
        stagger={0.08}
        threshold={0.1}
        className="relative text-center mb-10 sm:mb-14"
      >
        <BlurText
          text="Frequently Asked Questions"
          as="h2"
          className="font-display font-extrabold text-2xl sm:text-4xl md:text-5xl text-white tracking-tight leading-[1.15] justify-center"
          scrollDriven
          direction="bottom"
        />
        <p className="mt-3 sm:mt-4 text-sm sm:text-base text-white/60 max-w-xl mx-auto font-body">
          Answers about offline playback, supported devices, synced lyrics and installation.
        </p>
      </AnimatedContent>

      <AnimatedContent
        distance={65}
        direction="vertical"
        duration={0.75}
        ease="power3.out"
        blur={3}
        stagger={0.07}
        threshold={0.08}
        className="space-y-3.5 relative z-10"
      >
        {FAQS.map((faq, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div
              key={idx}
              className={`rounded-[20px] sm:rounded-[24px] border transition-all duration-300 overflow-hidden ${
                isOpen
                  ? 'bg-[#0E0C18]/90 border-white/[0.14] shadow-[0_15px_40px_-15px_rgba(0,0,0,0.8)]'
                  : 'bg-[#0A0912]/60 border-white/[0.06] hover:border-white/[0.1] hover:bg-[#0C0B14]/75'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleIndex(idx)}
                className="w-full py-4 sm:py-5 px-5 sm:px-7 flex items-center justify-between text-left gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#BF5AF2]/50"
                aria-expanded={isOpen}
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {faq.icon}
                  </div>
                  <span className="font-display font-semibold text-base sm:text-lg text-white">
                    {faq.question}
                  </span>
                </div>
                <div
                  className={`w-7 h-7 rounded-full bg-white/[0.04] flex items-center justify-center shrink-0 transition-transform duration-300 ${
                    isOpen ? 'rotate-180 bg-[#BF5AF2]/20 text-[#DAB9FF]' : 'text-white/40'
                  }`}
                >
                  <ChevronDown size={16} strokeWidth={2} />
                </div>
              </button>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <div className="px-5 sm:px-7 pb-5 sm:pb-6 pt-1 text-sm sm:text-base text-white/70 leading-relaxed font-body border-t border-white/[0.04] ml-11 sm:ml-12">
                      {faq.answer}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </AnimatedContent>
      <div className="mt-7 text-center space-x-6 text-[#DAB9FF] text-sm underline-offset-4">
        <a className="underline" href="/faq">AuraMusic FAQ</a><a className="underline" href="/contact">Get support</a>
      </div>
    </section>
  );
};

export default FaqSection;
