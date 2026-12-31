export type SeoRoute = 'home' | 'offline-music-player' | 'flac-player' | 'synced-lyrics' | 'faq' | 'github' | 'features' | 'download' | 'philosophy' | 'contact' | 'privacy' | 'terms';

export interface RouteSeoMetadata {
  route: SeoRoute;
  path: string;
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'article';
  ogImage: string;
  ogImageAlt: string;
  /** Date of the last meaningful content change, published as the sitemap lastmod. */
  updated: string;
}

export const CANONICAL_ORIGIN = 'https://listenwith-auramusic.vercel.app';

export const STUDIO_NAME = 'Manjadikuru Studio';
export const STUDIO_URL = 'https://manjadikurustudio.runs-on.dev';
export const SITE_NAME = 'AuraMusic';
// Several unrelated apps are called AuraMusic. Pair the name with the studio wherever a search engine reads it.
export const QUALIFIED_NAME = `${SITE_NAME} by ${STUDIO_NAME}`;
export const OG_IMAGE_ALT = `${QUALIFIED_NAME}. Free, ad-free music player for Android and Windows.`;
export const PORTFOLIO_URL = 'https://aboutabhishek.runs-on.dev/';
export const REPOSITORY = 'https://github.com/helloabhishek2004/AuraMusic';

export const ROUTE_SEO_CONFIG: Record<SeoRoute, RouteSeoMetadata> = {
  home: {
    route: 'home', updated: '2027-01-01',
    path: '/',
    title: 'AuraMusic by Manjadikuru Studio – Music Player for Android & Windows',
    description:
      'AuraMusic by Manjadikuru Studio is a free music player for Android and Windows without ads. Play MP3 and FLAC files offline and follow synced lyrics.',
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    ogType: 'website',
    ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  faq: {
    route: 'faq', updated: '2027-01-01', path: '/faq', title: 'AuraMusic FAQ – Offline Playback, Lyrics & Installation',
    description: 'Answers about AuraMusic for Android and Windows, supported devices, local audio formats, synced lyrics, offline listening and app updates.',
    canonicalUrl: CANONICAL_ORIGIN + '/faq', ogType: 'website',
    ogImage: CANONICAL_ORIGIN + '/og-image.png', ogImageAlt: OG_IMAGE_ALT,
  },
  github: {
    route: 'github', updated: '2027-01-01', path: '/github', title: 'AuraMusic GitHub – Source Code, Releases & Issues',
    description: 'Find the official AuraMusic GitHub repository, Android and Windows source code, release checksums, issue tracker and contribution guide.',
    canonicalUrl: CANONICAL_ORIGIN + '/github', ogType: 'website',
    ogImage: CANONICAL_ORIGIN + '/og-image.png', ogImageAlt: OG_IMAGE_ALT,
  },
  features: {
    route: 'features', updated: '2027-01-01', path: '/features',
    title: 'AuraMusic Features – Android & Windows Player Without Ads',
    description: 'Explore AuraMusic’s local MP3 and FLAC library, offline listening, synced lyrics, sleep timer and playlists on Android, and what the Windows app adds.',
    canonicalUrl: `${CANONICAL_ORIGIN}/features`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  download: {
    route: 'download', updated: '2027-01-01', path: '/download',
    title: 'Download AuraMusic for Windows and Android (APK)',
    description: 'Download the free AuraMusic player for Windows 10 and 11, or the signed APK for Android 7 and later. Ubuntu, Linux and Mac are coming soon.',
    canonicalUrl: `${CANONICAL_ORIGIN}/download`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  'offline-music-player': {
    route: 'offline-music-player', updated: '2026-12-27', path: '/offline-music-player', title: 'Offline Music Player for Android Without Ads | AuraMusic',
    description: 'Play MP3, FLAC, AAC and WAV files on Android with no ads, account or connection. See what AuraMusic does offline and how to set it up.',
    canonicalUrl: CANONICAL_ORIGIN + '/offline-music-player', ogType: 'article',
    ogImage: CANONICAL_ORIGIN + '/og-image.png', ogImageAlt: OG_IMAGE_ALT,
  },
  'flac-player': {
    route: 'flac-player', updated: '2026-12-27', path: '/flac-player', title: 'How to Play FLAC Files on Android | AuraMusic',
    description: 'Copy FLAC files to your Android phone and play them offline in a free player. Covers supported files, folders, missing songs and Bluetooth quality.',
    canonicalUrl: CANONICAL_ORIGIN + '/flac-player', ogType: 'article',
    ogImage: CANONICAL_ORIGIN + '/og-image.png', ogImageAlt: OG_IMAGE_ALT,
  },
  'synced-lyrics': {
    route: 'synced-lyrics', updated: '2026-12-27', path: '/synced-lyrics', title: 'Android Music Player With Synced Lyrics | AuraMusic',
    description: 'Follow lyrics line by line on Android and reopen them offline. Learn how AuraMusic finds synced lyrics and why some songs have none.',
    canonicalUrl: CANONICAL_ORIGIN + '/synced-lyrics', ogType: 'article',
    ogImage: CANONICAL_ORIGIN + '/og-image.png', ogImageAlt: OG_IMAGE_ALT,
  },
  philosophy: {
    route: 'philosophy', updated: '2027-01-01', path: '/philosophy',
    title: 'Our Philosophy | AuraMusic by Manjadikuru Studio',
    description: 'Why Manjadikuru Studio builds AuraMusic around ad-free listening, playback of your own music files and clear choices about connected services.',
    canonicalUrl: `${CANONICAL_ORIGIN}/philosophy`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  contact: {
    route: 'contact', updated: '2027-01-01', path: '/contact',
    title: 'Contact & App Support | AuraMusic',
    description: 'Report an AuraMusic bug, request a feature or find the privacy policy. Contact Manjadikuru Studio about collaboration and website services.',
    canonicalUrl: `${CANONICAL_ORIGIN}/contact`,
    ogType: 'website', ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  privacy: {
    route: 'privacy', updated: '2027-01-01',
    path: '/privacy',
    title: 'Privacy Policy | AuraMusic for Android and Windows',
    description:
      'Read how AuraMusic handles your local library, permissions, backups and optional connected accounts, including when the Android and Windows apps use the network.',
    canonicalUrl: `${CANONICAL_ORIGIN}/privacy`,
    ogType: 'article',
    ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
  },
  terms: {
    route: 'terms', updated: '2027-01-01',
    path: '/terms',
    title: 'Terms of Service | AuraMusic for Android and Windows',
    description:
      'Review the official AuraMusic Terms of Service covering source-available licensing, personal use on Android and Windows, local media playback, and legal disclaimers.',
    canonicalUrl: `${CANONICAL_ORIGIN}/terms`,
    ogType: 'article',
    ogImage: `${CANONICAL_ORIGIN}/og-image.png`,
    ogImageAlt: OG_IMAGE_ALT,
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
    upsertMetaTag('property', 'og:site_name', QUALIFIED_NAME);
    upsertMetaTag('property', 'og:url', meta.canonicalUrl);
    upsertMetaTag('property', 'og:title', meta.title);
    upsertMetaTag('property', 'og:description', meta.description);
    upsertMetaTag('property', 'og:image', meta.ogImage);
    upsertMetaTag('property', 'og:image:alt', meta.ogImageAlt);

    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:url', meta.canonicalUrl);
    upsertMetaTag('name', 'twitter:title', meta.title);
    upsertMetaTag('name', 'twitter:description', meta.description);
    upsertMetaTag('name', 'twitter:image', meta.ogImage);
    upsertMetaTag('name', 'twitter:image:alt', meta.ogImageAlt);
  }

  return meta;
}
