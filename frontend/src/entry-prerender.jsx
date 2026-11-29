// Build-time prerender of every public page (see scripts/prerender.mjs).
// AI crawlers and most bots don't run JavaScript, so these pages ship as real
// HTML: every heading, paragraph, FAQ answer, price and image alt text.
// The browser then mounts the SPA over it (createRoot, not hydrate, since the
// signed-in nav can differ from the static one).
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { Routes, Route } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import Homepage from './pages/Homepage';
import ServicePage from './pages/ServicePage';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';

export { PUBLIC_PAGES, SITE, OG_IMAGE } from './seo';

export function render(url = '/') {
  return renderToString(
    <StaticRouter location={url}>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Homepage />} />
          <Route path="/services/:slug" element={<ServicePage />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
        </Routes>
      </AuthProvider>
    </StaticRouter>,
  );
}
