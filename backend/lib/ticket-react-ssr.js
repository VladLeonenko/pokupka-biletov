/**
 * React SSR for money ticket URLs (renderToString + Emotion critical CSS).
 * Bundle: frontend/dist-ssr/renderTickets.js (cd frontend && npm run build:ssr).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { siteBaseUrl } from '../siteConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const SSR_BUNDLE = path.join(REPO_ROOT, 'frontend/dist-ssr/renderTickets.js');
const FRONTEND_ASSETS = path.join(REPO_ROOT, 'frontend/dist/assets');

const MANIFEST = path.join(FRONTEND_ASSETS, '../.vite/manifest.json');
let cssCache;

// Only static imports belong to the initial page. Lazy maps and extras load on demand.
function entryStyles(manifest, entry) {
  const seen = new Set();
  const hrefs = new Set();
  function visit(key) {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) return;
    for (const dep of chunk.imports || []) visit(dep);
    for (const file of chunk.css || []) {
      if (/^assets\/[\w./-]+\.css$/.test(file)) hrefs.add('/' + file);
    }
  }
  visit(entry);
  return [...hrefs];
}

function criticalCssHrefsForKind(kind) {
  try {
    const { mtimeMs } = fs.statSync(MANIFEST);
    if (cssCache?.mtimeMs !== mtimeMs) {
      const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
      cssCache = {
        mtimeMs,
        ticket: entryStyles(manifest, 'src/ssr/hydrateTicketApp.tsx'),
        home: entryStyles(manifest, 'src/ssr/hydrateHomeApp.tsx'),
      };
    }
    if (cssCache[kind]?.length) return cssCache[kind];
  } catch {
    // Older builds may not include a Vite manifest.
  }
  try {
    const prefixes = kind === 'ticket'
      ? ['ScrollToTop-', 'TicketCheckoutPage-', 'EventPosterCard-', 'TicketEventPosterImg-']
      : ['ScrollToTop-', 'HomePage-', 'EventPosterCard-', 'TicketEventPosterImg-', 'Neglinka'];
    return fs.readdirSync(FRONTEND_ASSETS)
      .filter(file => file.endsWith('.css') && prefixes.some(prefix => file.startsWith(prefix)))
      .map(file => '/assets/' + file);
  } catch {
    return [];
  }
}

export function isReactSsrTicketsPath(pathname) {
  const p = String(pathname || '').replace(/\/+$/, '') || '/';
  if (p === '/') return true;
  if (p.startsWith('/ticket/')) return true;
  return false;
}

let renderTicketsPageFn = null;
let loadAttempted = false;
let loadedMtime = 0;

async function loadRenderer() {
  if (!fs.existsSync(SSR_BUNDLE)) {
    if (!loadAttempted) {
      console.warn(
        '[ticket-react-ssr] Bundle missing:',
        SSR_BUNDLE,
        '— run: cd frontend && npm run build:ssr',
      );
    }
    loadAttempted = true;
    return null;
  }
  try {
    const { mtimeMs } = fs.statSync(SSR_BUNDLE);
    if (renderTicketsPageFn && loadedMtime === mtimeMs) return renderTicketsPageFn;
    const mod = await import(`${pathToFileURL(SSR_BUNDLE).href}?t=${mtimeMs}`);
    renderTicketsPageFn = mod.renderTicketsPage;
    loadedMtime = mtimeMs;
    if (typeof renderTicketsPageFn !== 'function') {
      console.error('[ticket-react-ssr] renderTicketsPage export missing');
      renderTicketsPageFn = null;
      return null;
    }
    loadAttempted = true;
    console.log('[ticket-react-ssr] Loaded', SSR_BUNDLE);
    return renderTicketsPageFn;
  } catch (err) {
    console.error('[ticket-react-ssr] Failed to load bundle:', err);
    return null;
  }
}

/**
 * @returns {Promise<{ html: string, css: string, stateScript: string, rootAttr: string, coverPreload?: string }|null>}
 */
export async function renderReactTicketsSsr(input) {
  const render = await loadRenderer();
  if (!render) return null;
  try {
    return render({
      ...input,
      baseUrl: input.baseUrl || siteBaseUrl(),
    });
  } catch (err) {
    console.error('[ticket-react-ssr] render failed for', input?.url, err);
    return null;
  }
}

/** Inject Emotion CSS + React HTML into Vite index shell. Mutual exclusion vs string SSR in #root. */
export function injectReactTicketsSsrIntoHtml(html, result, opts = {}) {
  if (!result?.html) return html;
  let out = html;
  const kind = opts.kind === 'ticket' ? 'ticket' : 'home';
  const cssLinks = criticalCssHrefsForKind(kind)
    .filter(href => !out.includes(`href="${href}"`) && !out.includes(`href='${href}'`))
    .map((href) => `<link rel="stylesheet" href="${href}" />`)
    .join('\n    ');
  const headBits = [result.css, cssLinks].filter(Boolean).join('\n    ');
  if (headBits && out.includes('</head>')) {
    out = out.replace('</head>', `${headBits}\n</head>`);
  }
  const rootInner = `<div id="root" ${result.rootAttr || 'data-react-ssr-home="1"'}>${result.html}</div>`;
  const withRoot = out.replace(
    /<div id="root"[^>]*>[\s\S]*?<\/div>\s*(?=<script)/i,
    `${rootInner}\n    `,
  );
  if (withRoot !== out) {
    out = withRoot;
  } else {
    out = out.replace(
      /<div id="root">\s*<div class="loading">Загрузка\.\.\.<\/div>\s*<\/div>/i,
      rootInner,
    );
  }
  if (result.stateScript) {
    if (out.includes('</body>')) {
      out = out.replace('</body>', `${result.stateScript}\n</body>`);
    } else {
      out += result.stateScript;
    }
  }
  /** Сразу Manrope/Geologica + ×1.5, без кадра Raleway до гидрации. */
  out = out.replace(/<body([^>]*)>/i, (full, attrs) => {
    let a = String(attrs || '');
    if (!/\bdata-tickets\s*=/.test(a)) a += ' data-tickets="true"';
    if (!/\bclass\s*=/.test(a)) a += ' class="tickets-theme"';
    else if (!/\btickets-theme\b/.test(a)) a = a.replace(/\bclass\s*=\s*(["'])([^"']*)\1/i, (m, q, cls) => `class=${q}${cls} tickets-theme${q}`);
    return `<body${a}>`;
  });
  return out;
}
