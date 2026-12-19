#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadEnv } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const indexPath = path.join(__dirname, '../dist/index.html');
const projectRoot = path.join(__dirname, '..');

function siteBaseUrl() {
  const env = loadEnv('production', projectRoot, '');
  return (env.VITE_SITE_URL || 'https://biletvsem.com').replace(/\/$/, '');
}

console.log('[fix-index-html] Looking for file:', indexPath);

if (!fs.existsSync(indexPath)) {
  console.log('[fix-index-html] File not found, skipping');
  process.exit(0);
}

try {
  let html = fs.readFileSync(indexPath, 'utf-8');
  const base = siteBaseUrl();
  if (html.includes('__SITE_BASE__')) {
    html = html.split('__SITE_BASE__').join(base);
    console.log('[fix-index-html] __SITE_BASE__ →', base);
  }
  console.log('[fix-index-html] File read, length:', html.length);

  // Находим основной script module src (динамически!)
  const scriptMatch = html.match(/<script type="module"[^>]*src="([^"]*)"[^>]*><\/script>/);
  if (!scriptMatch || !scriptMatch[1]) {
    console.log('[fix-index-html] No module script found, skipping');
    process.exit(0);
  }

  const mainScriptSrc = scriptMatch[1]; // e.g. "/assets/js/index-AbCdEf.js"
  console.log('[fix-index-html] Main script src:', mainScriptSrc);

  // Находим modulepreload ссылки
  const modulepreloadRegex = /<link rel="modulepreload"[^>]*>/g;
  const modulepreloads = html.match(modulepreloadRegex) || [];
  console.log('[fix-index-html] Found modulepreloads:', modulepreloads.length);

  // Собираем href всех preloads для предзагрузки
  const preloadHrefs = modulepreloads
    .map(tag => tag.match(/href="([^"]+)"/)?.[1])
    .filter(Boolean);

  // Only preload static dependencies needed for the SPA on catalog entry.
  const manifestPath = path.join(projectRoot, 'dist/.vite/manifest.json');
  if (fs.existsSync(manifestPath) && !html.includes('<!--catalog-start:')) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const seen = new Set();
    const hints = new Set();
    function visit(key) {
      if (seen.has(key)) return;
      seen.add(key);
      const chunk = manifest[key];
      if (!chunk) throw new Error('Missing catalog dependency ' + key);
      for (const file of [chunk.file, ...(chunk.css || [])]) {
        if (html.includes('href="/' + file + '"') || file === mainScriptSrc.slice(1)) continue;
        const rel = file.endsWith('.css') ? 'rel="preload" as="style"' : 'rel="modulepreload"';
        hints.add(`<link ${rel} crossorigin href="/${file}">`);
      }
      for (const dep of chunk.imports || []) visit(dep);
    }
    const findChunk = name => Object.keys(manifest).find(key => manifest[key].name === name);
    // Shared header, footer and consent styles must already apply to SSR.
    function stylesFor(name) {
      const styles = new Set();
      const visited = new Set();
      function collect(key) {
        if (visited.has(key)) return;
        visited.add(key);
        const chunk = manifest[key];
        if (!chunk) throw new Error('Missing SSR dependency of ' + name);
        for (const file of chunk.css || []) styles.add(file);
        for (const dep of chunk.imports || []) collect(dep);
      }
      collect(findChunk(name));
      return styles;
    }
    const home = stylesFor('hydrateHomeApp');
    const ticket = stylesFor('hydrateTicketApp');
    for (const file of stylesFor('bootstrapSpaApp')) {
      if (!home.has(file) || !ticket.has(file)) continue;
      if (!html.includes(`href="/${file}"`)) {
        html = html.replace('</head>', `<link rel="stylesheet" crossorigin href="/${file}"></head>`);
      }
    }
    const data = manifest[findChunk('catalog-data')];
    const env = loadEnv('production', projectRoot, 'VITE_');
    const api = env.VITE_API_URL?.trim().replace(/\/+$/, '').replace(/\/api$/, '');
    if (!env.VITE_GETBILET_PROTOCOL?.trim() && (!api || api === base)) {
      hints.add('<link rel="preload" as="fetch" crossorigin href="/api/bilet/meta">');
    }
    hints.add(`<script async type="module" fetchpriority="high" crossorigin src="/${data.file}"></script>`);
    // Start data before render-blocking stylesheets. Keep other hints at the end.
    html = html.replace(/<link rel="preconnect"/, `<!--catalog-start:${[...hints].join('')}:catalog-end--><link rel="preconnect"`);
    hints.clear();
    visit(findChunk('bootstrapCatalog'));
    html = html.replace('</head>', `<!--catalog-start:${[...hints].join('')}:catalog-end--></head>`);
  }

  // Оставляем стандартный <script type="module"> из Vite — динамический bootstrap ломал загрузку SPA.
  fs.writeFileSync(indexPath, html, 'utf-8');
  console.log('[fix-index-html] ✅ index.html saved (module script preserved)');
  console.log('[fix-index-html] Main bundle:', mainScriptSrc);
  console.log('[fix-index-html] Preloads:', modulepreloads.length);

} catch (error) {
  console.error('[fix-index-html] ❌ Error:', error.message);
  process.exit(1);
}
