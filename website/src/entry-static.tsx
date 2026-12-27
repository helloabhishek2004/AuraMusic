import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { Legal } from './pages/Legal';
import { questions } from './lib/faq';
import { App } from './App';
import { SiteGuide } from './pages/SiteGuide';
import { CANONICAL_ORIGIN, ROUTE_SEO_CONFIG, SITE_NAME, QUALIFIED_NAME, PORTFOLIO_URL, REPOSITORY, STUDIO_NAME, STUDIO_URL, type SeoRoute } from './lib/seo';
import { DIRECT_APK_DOWNLOAD_URL, FALLBACK_RELEASE } from './lib/release';

export const routes = Object.values(ROUTE_SEO_CONFIG);

export function renderPage(route: SeoRoute | '404') {
  if (route === 'home') return renderToString(<App />);
  if (route === 'privacy' || route === 'terms') return renderToString(<Legal privacy={route === 'privacy'} />);
  return renderToStaticMarkup(<SiteGuide route={route} />);
}

export function renderHead(route: SeoRoute | '404') {
  if (route === '404') return '<title>Page not found | AuraMusic</title><meta name="robots" content="noindex">';
  const meta = ROUTE_SEO_CONFIG[route];
  const siteId = CANONICAL_ORIGIN + '/#website';
  const appId = CANONICAL_ORIGIN + '/#software';
  const publisherId = STUDIO_URL + '/#organization';
  const describesApp = route === 'home' || route === 'download' || route === 'features';
  const page = {
    '@type': route === 'faq' ? 'FAQPage' : route === 'contact' ? 'ContactPage' : route === 'philosophy' ? 'AboutPage' : 'WebPage',
    '@id': meta.canonicalUrl + '#webpage',
    url: meta.canonicalUrl,
    name: meta.title,
    description: meta.description,
    inLanguage: 'en',
    about: { '@id': appId, name: SITE_NAME },
    breadcrumb: route === 'home' ? undefined : { '@id': meta.canonicalUrl + '#breadcrumb' },
    mainEntity: route === 'faq' ? questions.map(([name, text]) => ({
      '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text },
    })) : describesApp ? { '@id': appId } : route === 'github' ? {
      '@type': 'SoftwareSourceCode', name: 'AuraMusic for Android', codeRepository: REPOSITORY,
      programmingLanguage: ['Kotlin', 'TypeScript'], targetProduct: { '@id': appId },
    } : undefined,
    isPartOf: { '@id': siteId },
  };
  const graph: object[] = [
    page,
    { '@type': 'WebSite', '@id': siteId, name: QUALIFIED_NAME, alternateName: SITE_NAME, url: CANONICAL_ORIGIN + '/', publisher: { '@id': publisherId } },
    { '@type': 'Organization', '@id': publisherId, name: STUDIO_NAME, url: STUDIO_URL },
  ];
  if (route !== 'home') graph.push({
    '@type': 'BreadcrumbList',
    '@id': meta.canonicalUrl + '#breadcrumb',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: SITE_NAME, item: CANONICAL_ORIGIN + '/' },
      { '@type': 'ListItem', position: 2, name: meta.title, item: meta.canonicalUrl },
    ],
  });
  if (describesApp) graph.push(
    { '@type': 'Person', '@id': PORTFOLIO_URL + '#person', name: 'Abhishek S', url: PORTFOLIO_URL, sameAs: ['https://github.com/helloabhishek2004'] },
    {
      '@type': ['SoftwareApplication', 'MobileApplication'],
      '@id': appId,
      name: SITE_NAME,
      alternateName: QUALIFIED_NAME,
      disambiguatingDescription: 'The Android music player by Abhishek S and Manjadikuru Studio. Not affiliated with other apps or projects named AuraMusic or Aura Music.',
      operatingSystem: 'Android 7.0 and later',
      applicationCategory: 'MultimediaApplication',
      description: 'AuraMusic is a free offline music player for Android without ads. It plays local MP3, FLAC, AAC and WAV files, shows synced lyrics and can stream online.',
      url: CANONICAL_ORIGIN + '/',
      author: { '@id': PORTFOLIO_URL + '#person' },
      sameAs: [REPOSITORY],
      softwareVersion: FALLBACK_RELEASE.version,
      isAccessibleForFree: true,
      featureList: ['Offline playback', 'MP3, FLAC, AAC and WAV files', 'Local music library', 'Synced lyrics', 'Playlists', 'Sleep timer', 'No ads'],
      downloadUrl: DIRECT_APK_DOWNLOAD_URL,
      installUrl: ROUTE_SEO_CONFIG.download.canonicalUrl,
      releaseNotes: REPOSITORY + '/releases/tag/' + FALLBACK_RELEASE.tag,
      image: CANONICAL_ORIGIN + '/icon.png',
      publisher: { '@id': publisherId },
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    },
  );
  return renderToStaticMarkup(<>
    <title>{meta.title}</title>
    <link rel="canonical" href={meta.canonicalUrl} />
    <meta name="description" content={meta.description} />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta property="og:type" content={meta.ogType} />
    <meta property="og:site_name" content={QUALIFIED_NAME} />
    <meta property="og:title" content={meta.title} />
    <meta property="og:description" content={meta.description} />
    <meta property="og:url" content={meta.canonicalUrl} />
    <meta property="og:image" content={meta.ogImage} />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content={meta.ogImageAlt} />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content={meta.title} />
    <meta name="twitter:description" content={meta.description} />
    <meta name="twitter:image" content={meta.ogImage} />
    <meta name="twitter:image:alt" content={meta.ogImageAlt} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') }} />
  </>);
}
