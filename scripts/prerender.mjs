import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

// Only the production deployment may be indexed. Previews and local builds stay out of search engines.
// SITE_INDEXABLE=true|false forces either mode (used by the tests).
const indexable = process.env.SITE_INDEXABLE ? process.env.SITE_INDEXABLE === 'true' : process.env.VERCEL_ENV === 'production';

const template = await readFile('dist/index.html', 'utf8');
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
// JSON-LD sits inside <script>: keep "</script>" and similar sequences from closing it.
const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

try {
  const { App } = await vite.ssrLoadModule('/src/main.tsx');
  const { pageMeta } = await vite.ssrLoadModule('/src/content/pages.ts');
  const { siteOrigin } = await vite.ssrLoadModule('/src/site-flags.ts');
  const { site } = await vite.ssrLoadModule('/src/content/home.ts');
  const { blogPosts } = await vite.ssrLoadModule('/src/content/blog.ts');
  const url = route => `${siteOrigin}${route}`;
  const organization = { '@type': 'Organization', '@id': `${siteOrigin}/#organizacion`, name: 'Vasees', url: `${siteOrigin}/`, logo: url('/images/vasees-logo.png'), email: site.email, sameAs: site.social };

  function structuredData(route, meta) {
    if (route === '/') return jsonLd({ '@context': 'https://schema.org', '@graph': [organization, { '@type': 'WebSite', '@id': `${siteOrigin}/#sitio`, name: 'Vasees', url: `${siteOrigin}/`, inLanguage: 'es-CO', publisher: { '@id': organization['@id'] } }] });
    const post = meta.article && blogPosts.find(item => `/${item.slug}` === route);
    if (!post) return '';
    return jsonLd({
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.description,
      datePublished: post.date, dateModified: post.modified, inLanguage: 'es-CO', mainEntityOfPage: url(route),
      ...(meta.image ? { image: url(meta.image) } : {}),
      author: { '@type': 'Organization', name: 'Vasees', url: `${siteOrigin}/` }, publisher: organization,
    });
  }

  function head(html, route, meta) {
    const canonical = route === '/' ? `${siteOrigin}/` : url(route);
    const robots = indexable && !meta.noindex ? 'index, follow, max-image-preview:large' : 'noindex, nofollow';
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escape(meta.title)}</title>`);
    html = html.replace(/(<meta name="description" content=")[^"]*("\s*\/?>)/, `$1${escape(meta.description)}$2`);
    html = html.replace(/(<meta name="robots" content=")[^"]*("\s*\/?>)/, `$1${robots}$2`);
    html = html.replace(/(<meta property="og:title" content=")[^"]*("\s*\/?>)/, `$1${escape(meta.title)}$2`);
    html = html.replace(/(<meta property="og:description" content=")[^"]*("\s*\/?>)/, `$1${escape(meta.description)}$2`);
    if (meta.article) html = html.replace(/(<meta property="og:type" content=")[^"]*("\s*\/?>)/, '$1article$2');
    if (meta.image) html = html.replace(/(<meta property="og:image" content=")[^"]*("\s*\/?>)/, `$1${escape(url(meta.image))}$2`);
    const extra = [
      `<link rel="canonical" href="${escape(canonical)}" />`,
      `<meta property="og:url" content="${escape(canonical)}" />`,
      ...(meta.article ? [`<meta property="article:published_time" content="${meta.article.published}" />`, `<meta property="article:modified_time" content="${meta.article.modified}" />`] : []),
      structuredData(route, meta),
    ].filter(Boolean).join('\n    ');
    return html.replace('<!--vasees-seo-->', () => extra);
  }

  for (const [route, meta] of Object.entries(pageMeta)) {
    let html = template.replace('<div id="root"></div>', () => `<!--vasees-content:start--><div id="root">${renderToString(React.createElement(App, { initialPath: route }))}</div><!--vasees-content:end-->`);
    html = head(html, route, meta);
    // Each direct URL is a real static document; no host-specific rewrite is required.
    const folder = route === '/' ? 'dist' : path.join('dist', route.slice(1));
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'index.html'), html);
    // Clean URLs must receive the matching document even on static servers
    // that do not redirect directory URLs to a trailing slash.
    if (route !== '/') await writeFile(path.join('dist', `${route.slice(1)}.html`), html);
  }
  const notFound = renderToString(React.createElement(App, { initialPath: '/404' }));
  await writeFile('dist/404.html', template
    .replace('<div id="root"></div>', () => `<div id="root">${notFound}</div>`)
    .replace(/<title>[^<]*<\/title>/, '<title>Página no encontrada | Vasees</title>')
    .replace(/(<meta name="robots" content=")[^"]*("\s*\/?>)/, '$1noindex, nofollow$2')
    .replace('<!--vasees-seo-->', ''));

  // Sitemap with the indexable pages; articles carry their last modification date.
  const listed = Object.entries(pageMeta).filter(([, meta]) => !meta.noindex);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(([route, meta]) => `  <url><loc>${escape(route === '/' ? `${siteOrigin}/` : url(route))}</loc>${meta.article ? `<lastmod>${meta.article.modified}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  await writeFile('dist/sitemap.xml', sitemap);
  await writeFile('dist/robots.txt', indexable
    // Platform pages are not blocked here: crawlers must reach them to read their noindex.
    ? `User-agent: *\nAllow: /\n\nSitemap: ${siteOrigin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n');
  console.log(`Pre-rendered ${Object.keys(pageMeta).length} static routes and a 404 document; sitemap with ${listed.length} URLs; ${indexable ? 'indexable (production)' : 'not indexable (preview/local)'}.`);
} finally {
  await vite.close();
}
