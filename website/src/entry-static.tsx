import { renderToStaticMarkup } from 'react-dom/server';
import { App } from './App';
import { SiteGuide } from './pages/SiteGuide';
import { CANONICAL_ORIGIN, ROUTE_SEO_CONFIG, SITE_NAME, STUDIO_NAME, STUDIO_URL, type SeoRoute } from './lib/seo';
import { DIRECT_APK_DOWNLOAD_URL } from './lib/release';

export const routes = Object.values(ROUTE_SEO_CONFIG);

export function renderPage(route: SeoRoute | '404') {
  if (route === 'home' || route === 'privacy' || route === 'terms') {
    return renderToStaticMarkup(<App initialRoute={route} />);
  }
  return renderToStaticMarkup(<SiteGuide route={route} />);
}

export function renderHead(route: SeoRoute | '404') {
  if (route === '404') return '<title>Page not found | AuraMusic</title><meta name="robots" content="noindex">';
  const meta = ROUTE_SEO_CONFIG[route];
  const siteId = CANONICAL_ORIGIN + '/#website';
  const publisherId = STUDIO_URL + '/#organization';
  const page = {
    '@type': route === 'contact' ? 'ContactPage' : route === 'philosophy' ? 'AboutPage' : 'WebPage',
    '@id': meta.canonicalUrl + '#webpage',
    url: meta.canonicalUrl,
    name: meta.title,
    description: meta.description,
    isPartOf: { '@id': siteId },
  };
  const graph: object[] = [page];
  if (route === 'home') graph.push(
    { '@type': 'WebSite', '@id': siteId, name: SITE_NAME, alternateName: 'AuraMusic', url: CANONICAL_ORIGIN + '/', publisher: { '@id': publisherId } },
    { '@type': 'Organization', '@id': publisherId, name: STUDIO_NAME, url: STUDIO_URL },
    {
      '@type': ['SoftwareApplication', 'MobileApplication'],
      '@id': CANONICAL_ORIGIN + '/#software',
      name: 'AuraMusic',
      operatingSystem: 'Android 7.0 and later',
      applicationCategory: 'MultimediaApplication',
      description: meta.description,
      url: CANONICAL_ORIGIN + '/',
      downloadUrl: DIRECT_APK_DOWNLOAD_URL,
      screenshot: meta.ogImage,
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
    <meta property="og:site_name" content={SITE_NAME} />
    <meta property="og:title" content={meta.title} />
    <meta property="og:description" content={meta.description} />
    <meta property="og:url" content={meta.canonicalUrl} />
    <meta property="og:image" content={meta.ogImage} />
    <meta property="og:image:alt" content={meta.ogImageAlt} />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content={meta.title} />
    <meta name="twitter:description" content={meta.description} />
    <meta name="twitter:image" content={meta.ogImage} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\u003c') }} />
  </>);
}
