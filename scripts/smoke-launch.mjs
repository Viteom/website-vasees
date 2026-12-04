// Launch checks for the production deployment on www.vasees.co.
// Builds the site as production (indexable, School demo hidden, measurement after consent), then checks
// SEO files, redirects from the old WordPress URLs, the cookie notice, the hidden demo and the blog.
// It leaves a production-mode dist/: run `npm run build` again before the other smoke suites.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, access } from 'node:fs/promises';
import { chromium } from 'playwright-core';

let count = 0;
const ok = (condition, message) => { assert.ok(condition, message); count++; };
const origin = 'https://www.vasees.co';
const base = 'http://127.0.0.1:5179';

const build = spawnSync('npm run build', { stdio: 'inherit', shell: true, env: { ...process.env, SITE_INDEXABLE: 'true', PORTAL_DEMO: 'false', TRACKING: 'true' } });
ok(build.status === 0, 'Production-mode build succeeds');

const exists = file => access(file).then(() => true, () => false);
const read = file => readFile(file, 'utf8');
const documentFor = route => route === '/' ? 'dist/index.html' : `dist${route}/index.html`;
const blogSource = await read('src/content/blog.ts');
const posts = JSON.parse(blogSource.slice(blogSource.indexOf('= [') + 2, blogSource.lastIndexOf(']') + 1));
ok(posts.length === 11, 'The 11 articles of the previous blog are migrated');

// --- SEO files -------------------------------------------------------------------------------
const robots = await read('dist/robots.txt');
ok(/Allow: \//.test(robots) && robots.includes(`Sitemap: ${origin}/sitemap.xml`), 'robots.txt allows crawling and points to the sitemap');
const sitemap = await read('dist/sitemap.xml');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
for (const post of posts) ok(locs.includes(`${origin}/${post.slug}`), `sitemap lists /${post.slug}`);
for (const route of ['/', '/soluciones', '/escuela', '/la-chispa', '/blog', '/observatorio']) ok(locs.includes(route === '/' ? `${origin}/` : `${origin}${route}`), `sitemap lists ${route}`);
ok(!locs.some(loc => /\/escuela\/|\/admin|\/privacidad|\/terminos|\/cookies|\/kanna|\/studio/.test(loc)), 'sitemap leaves out the platform, legal drafts, Kánna and moved pages');
for (const loc of locs) {
  const route = loc.slice(origin.length).replace(/^$/, '/');
  const html = await read(documentFor(route === '' ? '/' : route));
  ok(html.includes('<meta name="robots" content="index, follow'), `${route}: indexable`);
  ok(html.includes(`<link rel="canonical" href="${loc}" />`), `${route}: canonical matches the sitemap`);
  ok(html.includes(`<meta property="og:url" content="${loc}"`), `${route}: og:url`);
  ok(/<meta property="og:image" content="https:\/\/www\.vasees\.co\/images\/[^"]+\.jpg"/.test(html), `${route}: JPG share image`);
}
for (const route of ['/escuela/inicio', '/escuela/ingresar', '/admin', '/privacidad', '/ecosistema/kanna']) {
  ok((await read(documentFor(route))).includes('<meta name="robots" content="noindex, nofollow" />'), `${route}: noindex`);
}
ok((await read('dist/404.html')).includes('noindex, nofollow'), '404: noindex');
const home = await read('dist/index.html');
const homeData = JSON.parse(home.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
ok(homeData['@graph'].some(item => item['@type'] === 'Organization' && item.sameAs.length === 3), 'Home: Organization structured data with social profiles');
for (const post of posts) {
  const html = await read(documentFor(`/${post.slug}`));
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  ok(data['@type'] === 'BlogPosting' && data.headline === post.title && data.datePublished === post.date, `/${post.slug}: BlogPosting data`);
  ok(html.includes('<meta property="og:type" content="article"'), `/${post.slug}: og:type article`);
  ok(await exists(`public/images/blog/share/${post.slug}.jpg`) && await exists(`public${post.image}`), `/${post.slug}: images exist`);
  ok(post.imageAlt.trim().length > 10, `/${post.slug}: image has a description`);
}

// --- Redirects from the previous site --------------------------------------------------------
const vercel = JSON.parse(await read('vercel.json'));
ok(vercel.trailingSlash === false, 'Trailing-slash URLs of the old site redirect to clean URLs');
const toRegex = source => new RegExp(`^${source.replace(/\./g, '\\.').replace(/:(\w+)\(([^)]+)\)/g, '(?<$1>$2)').replace(/:(\w+)\*/g, '(?<$1>.*)')}$`);
const resolve = url => {
  const path = url.replace(/\/$/, '') || '/';
  const rule = vercel.redirects.find(item => toRegex(item.source).test(path));
  return rule ? rule.destination : path;
};
const oldUrls = [
  '/', '/blog/', '/servicios/', '/metodologia/', '/experiencia/', '/experiencias/', '/formulario-proposito/', '/lachispa/',
  '/experiencia/experiencias-fundacion-provida-longevidad-con-proposito/', '/experiencia/intercargueros-andinos-del-camino-a-la-cultura/',
  '/politica-de-privacidad/', '/politica-de-tratamiento-de-datos-personales-habeas-data/', '/terminos-y-condiciones-de-uso/',
  '/author/admin/', '/author/adminvasees/', '/tag/proposito/', '/tag/branding-con-proposito/', '/category/blog/', '/feed/',
  '/sitemap_index.xml', '/post-sitemap.xml', '/page-sitemap.xml',
  ...posts.map(post => `/${post.slug}/`),
];
for (const url of oldUrls) {
  const destination = resolve(url);
  const [path] = destination.split(/[?#]/);
  const target = path === '/sitemap.xml' ? 'dist/sitemap.xml' : documentFor(path || '/');
  ok(await exists(target), `${url} → ${destination}`);
}
ok(resolve('/experiencia/intercargueros-andinos-del-camino-a-la-cultura/') === '/soluciones#cultura', 'Culture case lands on the culture section');
const header = vercel.headers.find(item => item.headers.some(h => h.key === 'X-Robots-Tag'));
ok(header && new RegExp(`^${header.has[0].value}$`).test('website-vasees.vercel.app') && !new RegExp(`^${header.has[0].value}$`).test('www.vasees.co'), 'vercel.app hosts are noindex, www.vasees.co is not');

// --- Browser: cookie notice, hidden demo, blog -----------------------------------------------
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5179', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '', browser;
server.stdout.on('data', data => logs += data);
server.stderr.on('data', data => logs += data);
try {
  for (let i = 0; i < 100 && !/Local/.test(logs); i++) {
    if (server.exitCode !== null) throw new Error(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Never reach the real measurement accounts from a test: requests are recorded and blocked.
  const thirdParty = [];
  await context.route(/googletagmanager\.com|google-analytics\.com|hs-scripts\.com|hs-analytics\.net|hubspot\.com|facebook\.net|facebook\.com/, route => { thirdParty.push(route.request().url()); route.abort(); });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  ok(await page.locator('.cookie-banner').isVisible(), 'Cookie notice shows on the first visit');
  ok(thirdParty.length === 0, 'Nothing is measured before consent');
  ok(await page.locator('a.whatsapp-button').getAttribute('href').then(href => href.startsWith('https://wa.me/573243322050')), 'WhatsApp button points to the Vasees number');
  await page.getByRole('button', { name: 'Solo necesarias' }).click();
  ok(!(await page.locator('.cookie-banner').count()), 'Declining closes the notice');
  await page.reload({ waitUntil: 'networkidle' });
  ok(!(await page.locator('.cookie-banner').count()) && thirdParty.length === 0 && !(await page.locator('#vasees-gtag').count()), 'Declined: the choice is remembered and nothing loads');

  await page.getByRole('button', { name: 'Preferencias de cookies' }).click();
  ok(await page.getByRole('checkbox', { name: /Medición/ }).isVisible(), 'Footer reopens the preferences');
  await page.getByRole('checkbox', { name: /Medición/ }).check();
  await page.getByRole('button', { name: 'Guardar preferencias' }).click();
  await page.waitForTimeout(300);
  ok(await page.locator('#vasees-gtag').count() === 1 && await page.locator('#hs-script-loader').count() === 1, 'Measurement accepted: Google tag and HubSpot load');
  ok(!(await page.locator('#vasees-meta-pixel').count()), 'Advertising declined: the Meta pixel does not load');
  ok(thirdParty.some(url => url.includes('GT-PJSW9HTK')) && thirdParty.some(url => url.includes('50276280')), 'Scripts use the Vasees accounts');

  await page.evaluate(() => localStorage.removeItem('vasees-consent-v1'));
  await page.goto(`${base}/escuela`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Aceptar todas' }).click();
  await page.waitForTimeout(300);
  ok(await page.locator('#vasees-meta-pixel').count() === 1, 'Accepting all loads the Meta pixel');
  ok(await page.locator('.header-cta').innerText().then(text => text.includes('Hablemos')), 'School page: header shows "Hablemos" instead of "Ingresar"');
  ok(!(await page.locator('a[href^="/escuela/ingresar"], a[href^="/admin"]').count()), 'School page: no links into the platform');
  for (const route of ['/escuela/ingresar', '/escuela/inicio', '/admin']) {
    await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
    ok((await page.locator('h1').innerText()).includes('abre pronto'), `${route}: shows that the platform opens soon`);
    ok(await page.locator('.site-header').count() === 1 && !(await page.locator('[class^="vp-"], [class*=" vp-"]').count()), `${route}: public layout, no demo`);
  }

  await page.goto(`${base}/blog`, { waitUntil: 'networkidle' });
  ok(await page.locator('.blog-card').count() === 11, 'Blog lists the 11 articles');
  await page.locator('.blog-card').first().click();
  await page.waitForURL(`${base}/${posts[0].slug}`);
  ok((await page.locator('h1').innerText()) === posts[0].title, 'Opening a card shows the article');
  ok(await page.title() === `${posts[0].title} | Vasees`, 'Article sets its title');
  ok(await page.locator('link[rel="canonical"]').getAttribute('href') === `${origin}/${posts[0].slug}`, 'Canonical follows in-app navigation');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/blog', `/${posts[4].slug}`]) {
      await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
      ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), `${route} at ${width}: no horizontal overflow`);
    }
  }
  await page.goto(`${base}/${posts[4].slug}/`, { waitUntil: 'networkidle' });
  ok(await page.locator('h1').count() === 1, 'Old URL with trailing slash renders the article');
  ok(errors.length === 0, `No page errors: ${errors.join(' | ')}`);
} finally {
  await browser?.close();
  server.kill();
}
console.log(`Launch smoke test passed: ${count} checks.`);
