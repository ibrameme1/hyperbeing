// Prerender every public page into its own HTML file, each with its own
// <title>, description, canonical, Open Graph tags and breadcrumb JSON-LD,
// and keep the empty SPA shell (marked noindex) as dist/app.html for the
// signed-in app routes. vercel.json maps each public path to its file.
//
// Runs after `vite build` and `vite build --ssr src/entry-prerender.jsx`.
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const ssrDir = path.join(root, 'dist-prerender');

const shell = readFileSync(path.join(dist, 'index.html'), 'utf8');
const marker = '<div id="root"></div>';
if (!shell.includes(marker)) throw new Error('prerender: #root placeholder not found in dist/index.html');

const { render, PUBLIC_PAGES, SITE } = await import(pathToFileURL(path.join(ssrDir, 'entry-prerender.js')).href);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Swap one tag's attribute value in the shell head; fail loudly if the tag is
// missing so a template edit can't silently ship every page with the
// homepage's canonical again.
function setAttr(html, re, value) {
  if (!re.test(html)) throw new Error(`prerender: head tag not found: ${re}`);
  return html.replace(re, (_, a, b) => `${a}${esc(value)}${b}`);
}

function headFor(page) {
  const url = SITE + page.path;
  let h = shell;
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${esc(page.title)}</title>`);
  h = setAttr(h, /(<meta name="description" content=")[^"]*(")/, page.description);
  h = setAttr(h, /(<link rel="canonical" href=")[^"]*(")/, url);
  h = setAttr(h, /(<meta property="og:url" content=")[^"]*(")/, url);
  h = setAttr(h, /(<meta property="og:title" content=")[^"]*(")/, page.ogTitle || page.title);
  h = setAttr(h, /(<meta property="og:description" content=")[^"]*(")/, page.description);
  h = setAttr(h, /(<meta name="twitter:title" content=")[^"]*(")/, page.ogTitle || page.title);
  h = setAttr(h, /(<meta name="twitter:description" content=")[^"]*(")/, page.description);
  const md = page.path === '/' ? `${SITE}/index.md` : `${url}/index.md`;
  h = setAttr(h, /(<link rel="alternate" type="text\/markdown" href=")[^"]*(")/, md);
  if (page.breadcrumb) {
    const items = [['HyperBeing', SITE + '/'], ...page.breadcrumb.map((n, i, a) => [n, i === a.length - 1 ? url : null])]
      .filter(([, u], i) => i === 0 || u)
      .map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item }));
    const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items });
    h = h.replace('</head>', `<script type="application/ld+json">${ld}</script>\n</head>`);
  }
  return h;
}

const written = [];
for (const page of PUBLIC_PAGES) {
  const body = render(page.path);
  if (page.path === '/' && !body.includes('Presentations that make people go')) throw new Error('prerender: landing page did not render');
  if (body.length < 2000) throw new Error(`prerender: ${page.path} rendered almost nothing`);
  const html = headFor(page).replace(marker, `<div id="root">${body}</div>`);
  const file = page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;
  mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
  writeFileSync(path.join(dist, file), html);
  written.push(`${page.path} -> ${file} (${Math.round(body.length / 1024)} kB)`);
}

// The app shell serves signed-in routes, /login and unknown paths: keep them
// out of the index and don't let them claim the homepage as canonical.
const app = shell
  .replace(/<link rel="canonical"[^>]*>\s*/, '')
  .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex" />');
if (!app.includes('content="noindex"')) throw new Error('prerender: could not mark app.html noindex');
writeFileSync(path.join(dist, 'app.html'), app);
rmSync(ssrDir, { recursive: true, force: true });
console.log('prerender:\n  ' + written.join('\n  ') + '\n  shell -> app.html (noindex)');
