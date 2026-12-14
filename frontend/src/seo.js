// One source of truth for every public page's search metadata. Read by:
//   - scripts/prerender.mjs: writes each page's <title>, description,
//     canonical, Open Graph tags and JSON-LD into its static HTML (crawlers
//     and AI bots mostly don't run JavaScript);
//   - useSeo(): keeps document.title / description / canonical right when
//     the SPA navigates between these pages in the browser.
// Adding a public page: add it here, to App.jsx, to sitemap.xml and llms.txt.
import { useEffect } from 'react';
import { SERVICE_PAGES } from './data/servicePages';

export const SITE = 'https://www.hyperbeing.co';
export const OG_IMAGE = `${SITE}/og-image.jpg`;

const HOME = {
  path: '/',
  // Lead with the phrase people search for; keep the brand line after it.
  title: 'AI Presentation Maker That Designs Every Slide | HyperBeing',
  description: 'HyperBeing is an AI presentation maker that works like an AI employee: brief it with notes, files or your voice and get a beautiful deck designed for your brand. Editable PowerPoint export. Start free.',
  ogTitle: 'HyperBeing: hire the AI that makes people ask how?',
};

export const PUBLIC_PAGES = [
  HOME,
  ...Object.entries(SERVICE_PAGES).map(([slug, p]) => ({
    path: `/services/${slug}`,
    title: `AI ${p.title.replace(/s$/, '')} Maker | HyperBeing`,
    description: p.metaDescription,
    breadcrumb: ['Use cases', p.title],
  })),
  {
    path: '/terms',
    title: 'Terms of Service | HyperBeing',
    description: 'The terms that govern your use of HyperBeing, the AI presentation maker: accounts, credits, subscriptions, acceptable use and content ownership.',
  },
  {
    path: '/privacy',
    title: 'Privacy Policy | HyperBeing',
    description: 'How HyperBeing collects, uses and protects your data, including briefs, uploaded files and generated slides. Voice input is transcribed on your device.',
  },
];

export const pageMeta = (path) => PUBLIC_PAGES.find((p) => p.path === path) || null;

// Keeps the head right during client-side navigation (the prerendered HTML
// already has it for first loads and for crawlers).
export function useSeo(path) {
  useEffect(() => {
    const m = pageMeta(path);
    if (!m) return;
    document.title = m.title;
    const set = (sel, attr, val) => { const el = document.head.querySelector(sel); if (el) el.setAttribute(attr, val); };
    set('meta[name="description"]', 'content', m.description);
    set('link[rel="canonical"]', 'href', SITE + m.path);
    set('meta[property="og:url"]', 'content', SITE + m.path);
    set('meta[property="og:title"]', 'content', m.ogTitle || m.title);
    set('meta[property="og:description"]', 'content', m.description);
  }, [path]);
}
