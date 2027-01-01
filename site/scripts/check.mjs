import { parse } from 'parse5';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';
const origin = 'https://muchosalexis.github.io',
  prefix = '/cactusdock/';
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');
const read = (file) => readFileSync('dist/' + file, 'utf8');
const titles = new Set(),
  descriptions = new Set();
function* nodes(root) {
  if (root.tagName) yield root;
  for (const child of root.childNodes ?? []) yield* nodes(child);
}
const verification = 'google123019636b838e0d.html';
assert.equal(read(verification).trim(), `google-site-verification: ${verification}`);
for (const file of readdirSync('dist', { recursive: true }).filter((x) => x.endsWith('.html'))) {
  if (file === verification) continue;
  const canonical = origin + prefix + file.replace(/index\.html$/, '');
  const html = read(file);
  let title = '',
    description = '',
    schema,
    url = '',
    headingCount = 0;
  const social = new Set();
  for (const node of nodes(parse(html))) {
    const a = Object.fromEntries(node.attrs.map((x) => [x.name, x.value]));
    if (node.tagName === 'title') title = node.childNodes[0].value;
    if (node.tagName === 'h1') headingCount++;
    if (a.name === 'description') description = a.content;
    if (a.rel === 'canonical') url = a.href;
    if (a.type === 'application/ld+json') schema = JSON.parse(node.childNodes[0].value);
    if (a.property || a.name) social.add(a.property || a.name);
    if (node.tagName === 'img') assert('alt' in a, file);
    for (const ref of [a.src, a.srcset, a.href, a.poster, a['data-src'], a.property === 'og:image' && a.content].filter(
      Boolean,
    )) {
      const target = new URL(ref, canonical);
      if (target.origin !== origin) continue;
      assert(target.pathname.startsWith(prefix), ref);
      const path = target.pathname.slice(prefix.length) + (target.pathname.endsWith('/') ? 'index.html' : '');
      assert(existsSync('dist/' + path), file + ' → ' + ref);
      if (target.hash) assert(read(path).includes('id="' + target.hash.slice(1) + '"'), ref);
    }
  }
  assert.equal(headingCount, 1, file);
  if (file === '404.html') {
    assert(html.includes('noindex'));
    continue;
  }
  assert.equal(url, canonical);
  assert(sitemap.includes('<loc>' + canonical + '</loc>'), file);
  assert(title && !titles.has(title) && description && !descriptions.has(description), file);
  titles.add(title);
  descriptions.add(description);
  assert(['SoftwareApplication', 'BreadcrumbList'].includes(schema?.['@type']), file);
  for (const key of ['og:url', 'og:title', 'og:image', 'twitter:card', 'twitter:image'])
    assert(social.has(key), file);
}
assert.equal(sitemap.match(/<loc>/g).length, titles.size);
assert(read('robots.txt').includes(origin + prefix + 'sitemap.xml'));
assert(statSync('dist/media/social.jpg').size < 1_000_000);
console.log('Verified', titles.size, 'pages, local links, assets, metadata and sitemap.');
