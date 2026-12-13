export type SeoRoute = 'home' | 'features' | 'download' | 'philosophy' | 'contact' | 'privacy' | 'terms';

export interface RouteSeoMetadata {
  route: SeoRoute;
  path: string;
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'article';
  ogImage: string;
  ogImageAlt: string;
}

export const CANONICAL_ORIGIN = 'https://listenwith-auramusic.vercel.app';

export const STUDIO_NAME = 'Manjadikuru Studio';
export const STUDIO_URL = 'https://manjadikurustudio.runs-on.dev';
export const SITE_NAME = 'AuraMusic by Manjadikuru Studio';

export const ROUTE_SEO_CONFIG: Record<SeoRoute, RouteSeoMetadata> = {
  home: {
    route: 'home',
    path: '/',
    title: 'AuraMusic | Free Ad-Free Music Player for Android',
    description:
      'Download AuraMusic, a free, ad-free Android music player from Manjadikuru Studio. Play local files, listen offline and follow synced lyrics.',
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    ogType: 'website',
    ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android application interface with Liquid Glass design and native Media3 audio engine',
  },
  features: {
    route: 'features', path: '/features',
    title: 'Ad-Free Android Music Player Features | AuraMusic',
    description: 'Explore AuraMusic’s local MP3 and FLAC library, offline listening, synced lyrics, sleep timer, playlists and native Android playback controls.',
    canonicalUrl: `${CANONICAL_ORIGIN}/features`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android player',
  },
  download: {
    route: 'download', path: '/download',
    title: 'Download AuraMusic APK | Free Android Music Player',
    description: 'Get the official signed AuraMusic APK for Android 7 and later. Check compatibility and learn how to install or update your ad-free music player.',
    canonicalUrl: `${CANONICAL_ORIGIN}/download`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android player',
  },
  philosophy: {
    route: 'philosophy', path: '/philosophy',
    title: 'Our Philosophy | AuraMusic by Manjadikuru Studio',
    description: 'Why Manjadikuru Studio builds AuraMusic around ad-free listening, playback of your own music files and clear choices about connected services.',
    canonicalUrl: `${CANONICAL_ORIGIN}/philosophy`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android player',
  },
  contact: {
    route: 'contact', path: '/contact',
    title: 'Contact & App Support | AuraMusic for Android',
    description: 'Report an AuraMusic bug, request a feature or find the privacy policy. Contact Manjadikuru Studio about collaboration and website services.',
    canonicalUrl: `${CANONICAL_ORIGIN}/contact`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android player',
  },
  privacy: {
    route: 'privacy',
    path: '/privacy',
    title: 'Privacy Policy — AuraMusic Ad-Free Android Music Player',
    description:
      'Read how AuraMusic handles your local library, permissions, backups and optional connected accounts, including when the Android app uses the network.',
    canonicalUrl: `${CANONICAL_ORIGIN}/privacy`,
    ogType: 'article',
    ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Android player',
  },
  terms: {
    route: 'terms',
    path: '/terms',
    title: 'Terms of Service — AuraMusic Android Music Player',
    description:
      'Review the official AuraMusic Terms of Service covering source-available licensing, personal Android APK usage, local media playback, and legal disclaimers.',
    canonicalUrl: `${CANONICAL_ORIGIN}/terms`,
    ogType: 'article',
    ogImage: `${CANONICAL_ORIGIN}/aura_screen.png`,
    ogImageAlt: 'AuraMusic Terms of Service — Official Legal Documentation',
  },
};

export function getRouteSeoMetadata(route: SeoRoute, currentOrigin?: string): RouteSeoMetadata {
  const base = ROUTE_SEO_CONFIG[route] || ROUTE_SEO_CONFIG.home;
  const origin =
    currentOrigin && currentOrigin.startsWith('http') && !currentOrigin.includes('localhost')
      ? currentOrigin.replace(/\/$/, '')
      : CANONICAL_ORIGIN;

  return {
    ...base,
    canonicalUrl: `${origin}${base.path}`,
  };
}

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applyRouteSeo(route: SeoRoute): RouteSeoMetadata {
  const meta = getRouteSeoMetadata(route);

  if (typeof document !== 'undefined') {
    document.title = meta.title;
    upsertCanonicalLink(meta.canonicalUrl);

    upsertMetaTag('name', 'title', meta.title);
    upsertMetaTag('name', 'description', meta.description);

    upsertMetaTag('property', 'og:type', meta.ogType);
    upsertMetaTag('property', 'og:site_name', SITE_NAME);
    upsertMetaTag('property', 'og:url', meta.canonicalUrl);
    upsertMetaTag('property', 'og:title', meta.title);
    upsertMetaTag('property', 'og:description', meta.description);
    upsertMetaTag('property', 'og:image', meta.ogImage);
    upsertMetaTag('property', 'og:image:alt', meta.ogImageAlt);

    upsertMetaTag('name', 'twitter:card', 'summary');
    upsertMetaTag('name', 'twitter:url', meta.canonicalUrl);
    upsertMetaTag('name', 'twitter:title', meta.title);
    upsertMetaTag('name', 'twitter:description', meta.description);
    upsertMetaTag('name', 'twitter:image', meta.ogImage);
    upsertMetaTag('name', 'twitter:image:alt', meta.ogImageAlt);
  }

  return meta;
}
