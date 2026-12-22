import { getApiBase } from './apiBase';
import { reachMetrikaGoal } from './yandexMetrika';
import { NUTCRACKER_ID } from './nutcrackerPreorder';

const cards = new Map<string,string>();
const seen = new Set<string>();
let memory: { id: string; time: number; channel: string } | undefined;

function source() {
  const params = new URLSearchParams(location.search);
  if (params.has('yclid') || params.has('gclid') || /^(cpc|ppc|paid)$/i.test(params.get('utm_medium') || '')) return 'ads';
  const ref = document.referrer && new URL(document.referrer).hostname;
  if (!ref || ref === location.hostname) return 'direct';
  return /(^|\.)(yandex|ya|google|bing|duckduckgo)\./i.test(ref) ? 'search' : 'external';
}

function currentVisit() {
  const time = Date.now();
  try { memory ??= JSON.parse(sessionStorage.getItem('bv_ticket_visit') || 'null'); } catch { /* private mode */ }
  if (!memory?.id || !(time - memory.time < 1800000)) {
    memory = { id: crypto.randomUUID(), time, channel: source() };
    seen.clear();
  }
  memory.time = time;
  try { sessionStorage.setItem('bv_ticket_visit', JSON.stringify(memory)); } catch { /* use memory */ }
  return memory;
}

export function registerCard(id: string, title: string, venue?: string | null) {
  if (!id || !title) return;
  const slug = location.pathname.startsWith('/ticket/') ? location.pathname.split('/')[2] || id : id;
  if (id === NUTCRACKER_ID || /большо[йг].{0,6}театр|габт|bolsho[iy]|щелкунчик|shchelkun|nutcracker/i.test([slug, title, venue].join(' '))) {
    cards.delete(id);
    return;
  }
  cards.set(id, /^[\w-]{1,200}$/.test(slug) ? slug : id);
}

export function ticketVisit(id: string) {
  try { if (cards.has(id)) return currentVisit().id; } catch { /* never block checkout */ }
}

// Existing goals keep their original parameters. No contact fields, URLs or error messages.
export function ticketEvent(repertoire: string, event: string, existing = false) {
  try {
    const slug = cards.get(repertoire);
    if (!slug) return;
    const { id: visit, channel } = currentVisit();
    const key = [visit, repertoire, event].join(':');
    if (seen.has(key)) return;
    seen.add(key);
    const device = matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop';
    void fetch(getApiBase() + '/api/public/analytics/ticket-event', {
      method: 'POST', credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visit, repertoire, slug, device, channel, event }),
    }).then(r => { if (!r.ok) seen.delete(key); }).catch(() => seen.delete(key));
    if (!existing) reachMetrikaGoal(event, { repertoire_id: repertoire });
  } catch { /* telemetry is optional */ }
}

export function watchPicker(id: string) {
  const root = document.getElementById('ticket-places-and-prices');
  if (!cards.has(id) || !root || !window.IntersectionObserver || !window.MutationObserver) return;
  const visibility = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting || !e.intersectionRect.height) continue;
      ticketEvent(id, 'picker_target');
      if (e.target.hasAttribute('data-ticket-map')) ticketEvent(id, 'map_visible');
      visibility.unobserve(e.target);
    }
  });
  const targets = new Set<Element>();
  const find = () => {
    for (const selector of ['[data-ticket-map]', '[data-ticket-seat]']) {
      const el = root.querySelector(selector);
      if (el && !targets.has(el)) { targets.add(el); visibility.observe(el); }
    }
  };
  find();
  const observer = new MutationObserver(find);
  observer.observe(root, { childList: true, subtree: true });
  return () => { observer.disconnect(); visibility.disconnect(); };
}
