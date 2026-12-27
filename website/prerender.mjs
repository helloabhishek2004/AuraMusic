import { readFile, writeFile } from 'node:fs/promises';
import { renderHead, renderPage, routes } from './dist-ssr/entry-static.js';

const template = await readFile('dist/index.html', 'utf8');
const headMarker = /<!-- route-metadata -->[\s\S]*?<!-- \/route-metadata -->/;
const rootMarker = /<div id="root">[\s\S]*?<\/div>\s*<\/div>/;
if (!headMarker.test(template) || !rootMarker.test(template)) throw new Error('Missing static HTML markers');

for (const route of [...routes.map(({ route }) => route), '404']) {
  const filename = route === 'home' ? 'index' : route;
  let html = template.replace(headMarker, () => renderHead(route)).replace(rootMarker, () => '<div id="root">' + renderPage(route) + '</div>');
  if (route === '404') html = html.replace(/<script type="module"[^>]*><\/script>/g, '');
  if (route === 'home') {
    // Avoid a second round trip before the first paint of the landing page.
    const css = html.match(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/);
    if (css) {
      const styles = await readFile('dist' + css[1], 'utf8');
      html = html.replace(css[0], () => '<style>' + styles + '</style>');
    }
  }
  await writeFile('dist/' + filename + '.html', html);
}

const urls = routes.map(({ canonicalUrl, updated }) => '  <url><loc>' + canonicalUrl + '</loc><lastmod>' + updated + '</lastmod></url>').join('\n');
await writeFile('dist/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n');
