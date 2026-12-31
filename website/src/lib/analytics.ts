import { PORTFOLIO_URL, CANONICAL_ORIGIN } from './seo';

/**
 * Google Analytics 4 (GA4) Integration & Event Tracking Service
 *
 * Provides typed helpers for tracking:
 * - Pageviews (SPA routes & sections)
 * - APK Downloads
 * - Navigation & Redirects
 * - GitHub Repository visits
 * - Creator Portfolio visits
 * - Socials / Sponsorship visits
 * - Track Skip events (Next / Previous)
 * - Share Link actions
 * - Audio Play / Pause
 * - Sound Mood / Profile changes
 * - FAQ interactions
 */

declare global {
  interface Window {
    dataLayer: any[];
    gtag: (...args: any[]) => void;
    GA_MEASUREMENT_ID?: string;
  }
}

// Default Measurement ID can be supplied via Vite environment variables or window global
export const GA_MEASUREMENT_ID: string =
  (typeof import.meta !== "undefined" &&
    import.meta.env?.VITE_GA_MEASUREMENT_ID) ||
  (typeof window !== "undefined" && window.GA_MEASUREMENT_ID) ||
  "G-TX8EQV2624";

let isInitialized = false;
const preference = 'aura.website.analytics';

function enableAnalytics() {
  if (isInitialized || !/^G-[A-Z0-9]+$/.test(GA_MEASUREMENT_ID)) return;
  isInitialized = true;
  window.dataLayer ||= [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', {
    analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
  window.gtag('js', new Date());
  window.gtag('config', GA_MEASUREMENT_ID, {
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    cookie_domain: 'none',
  });
  trackPageView(location.pathname, document.title);
  const tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_MEASUREMENT_ID;
  document.head.appendChild(tag);
}

export function initGA() {
  const panel = document.querySelector<HTMLElement>('.analytics-box');
  if (!panel) return;
  const production = location.origin === CANONICAL_ORIGIN && import.meta.env.PROD;
  let choice: string | null = null;
  try { choice = localStorage.getItem(preference); } catch { /* Storage blocked */ }
  panel.hidden = choice === 'yes' || choice === 'no';
  if (production && choice === 'yes') enableAnalytics();

  document.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-analytics-settings]')) {
      panel.hidden = false;
      panel.querySelector('button')?.focus();
      return;
    }
    const value = e.target.closest<HTMLElement>('[data-choice]')?.dataset.choice;
    if (value === 'yes' || value === 'no') {
      panel.hidden = true;
      try { localStorage.setItem(preference, value); } catch { /* Session only */ }
      if (production && value === 'yes') enableAnalytics();
      if (value === 'no') {
        if (isInitialized) window.gtag('consent', 'update', { analytics_storage: 'denied' });
        for (const cookie of document.cookie.split(';')) {
          const name = cookie.split('=')[0].trim();
          if (/^_ga($|_)/.test(name)) document.cookie = name + '=; Max-Age=0; Path=/';
        }
        if (isInitialized) location.reload();
      }
      return;
    }
    const link = e.target.closest('a');
    if (!link || !document.querySelector('[data-guide]')) return;
    if (/\.(apk|exe|deb|AppImage|dmg)$/.test(link.pathname)) {
      const filename = link.pathname.split('/').pop() || '';
      trackDownload(link.pathname.split('/').at(-2)?.replace('desktop-', '') || '', filename, 'download_guide');
    } else if (link.hostname === 'github.com') trackGithubVisit(location.pathname, link.href);
    else if (link.origin === location.origin) trackPageRedirect(link.pathname);
  });
}

export function gtagSafe(...args: any[]): void {
  if (typeof window !== "undefined" && typeof window.gtag === "function") {
    try {
      window.gtag(...args);
    } catch (err) {
      console.warn("[GA4] Error executing gtag:", err);
    }
  }

  if (import.meta.env?.DEV) {
    console.debug("[GA4 Event]", ...args);
  }
}

/**
 * Track SPA Virtual Page View
 */
export function trackPageView(pagePath: string, pageTitle?: string): void {
  gtagSafe("event", "page_view", {
    page_path: pagePath,
    page_title:
      pageTitle || (typeof document !== "undefined" ? document.title : ""),
    page_location: typeof window !== "undefined" ? window.location.origin + window.location.pathname : "",
  });
}

/**
 * Track APK Downloads
 */
export function trackDownload(
  version: string,
  fileName: string,
  source: string = "website",
): void {
  // Placement must never use GA’s campaign source parameter.
  // Count a download intent once. The GitHub transfer happens outside this site.
  gtagSafe("event", fileName.endsWith('.apk') ? "download_apk" : "download_desktop", {
    version,
    apk_name: fileName,
    interaction_location: source,
  });
}

/**
 * Track Page Redirect / Section Navigation
 */
export function trackPageRedirect(
  destination: string,
  type: "internal_nav" | "route_change" = "internal_nav",
): void {
  gtagSafe("event", "page_redirect", {
    destination,
    redirect_type: type,
  });
}

/**
 * Track GitHub Repository visits
 */
export function trackGithubVisit(
  source: string,
  url: string = "https://github.com/helloabhishek2004/AuraMusic",
): void {
  gtagSafe("event", "github_visit", {
    interaction_location: source,
    url,
  });

  gtagSafe("event", "outbound_click", {
    destination: "github",
    interaction_location: source,
    url,
  });
}

/**
 * Track Portfolio visits
 */
export function trackPortfolioVisit(
  source: string,
  url: string = PORTFOLIO_URL,
): void {
  gtagSafe("event", "portfolio_visit", {
    interaction_location: source,
    url,
  });

  gtagSafe("event", "outbound_click", {
    destination: "portfolio",
    interaction_location: source,
    url,
  });
}

/**
 * Track Socials / Sponsorship visits (e.g. Buy Me a Coffee)
 */
export function trackSocialVisit(
  platform: string,
  url: string,
  source: string,
): void {
  gtagSafe("event", "social_visit", {
    platform,
    interaction_location: source,
    url,
  });

  gtagSafe("event", "outbound_click", {
    destination: platform,
    interaction_location: source,
    url,
  });
}

/**
 * Track Track Skip actions (Skip Forward / Skip Backward in player)
 */
export function trackTrackSkipped(
  direction: "next" | "prev",
  trackTitle: string = "Aura Track",
  source: string = "showcase",
): void {
  gtagSafe("event", "track_skipped", {
    direction,
    track_title: trackTitle,
    interaction_location: source,
  });
}

/**
 * Track Link Sharing (Native Share or Clipboard copy)
 */
export function trackShareLink(
  method: "native_share" | "clipboard_copy",
  url: string = typeof window !== "undefined" ? window.location.href : "",
): void {
  gtagSafe("event", "share", {
    method,
    content_type: "website_link",
    item_id: url,
  });

  gtagSafe("event", "share_link", {
    method,
    shared_url: url,
  });
}

/**
 * Track Audio Play / Pause actions
 */
export function trackAudioPlayback(
  action: "play" | "pause",
  trackTitle: string = "Sonic Nebula",
  source: string = "hero",
): void {
  gtagSafe("event", action === "play" ? "audio_play" : "audio_pause", {
    track_title: trackTitle,
    interaction_location: source,
  });
}

/**
 * Track Sound Mood / Profile change in Option Wheel
 */
export function trackSoundProfileChange(mood: string): void {
  gtagSafe("event", "sound_profile_change", {
    mood,
  });
}

/**
 * Track FAQ item expand/collapse
 */
export function trackFaqToggle(question: string, isOpen: boolean): void {
  gtagSafe("event", "faq_toggle", {
    question,
    state: isOpen ? "opened" : "closed",
  });
}

/**
 * Track Lyrics view action
 */
export function trackLyricsView(trackTitle?: string): void {
  gtagSafe("event", "lyrics_view", {
    track_title: trackTitle || "Current Track",
  });
}

/**
 * Share website helper that triggers native sharing or copies to clipboard
 */
export async function shareAuraWebsite(): Promise<
  "shared" | "copied" | "failed"
> {
  const url =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://listenwith-auramusic.vercel.app";
  const title = "AuraMusic — Free, Ad-Free Offline Android Music Player";
  const text =
    "Discover AuraMusic: 100% free, ad-free Android music player with offline playback, native Media3 engine, and synced lyrics.";

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({ title, text, url });
      trackShareLink("native_share", url);
      return "shared";
    } catch (err: any) {
      if (err?.name === "AbortError") {
        // User cancelled share dialog
        return "failed";
      }
      // Fallback to clipboard if share threw unexpected error
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      trackShareLink("clipboard_copy", url);
      return "copied";
    } catch {
      return "failed";
    }
  }

  return "failed";
}
