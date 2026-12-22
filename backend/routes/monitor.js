// Управление мониторами-снайперами из админки (старт/стоп через PM2).
import express from 'express';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { requireAuth, requireAdminOrSalesManager } from '../middleware/auth.js';

const require = createRequire(import.meta.url);

const MONITORS = [
  { name: 'sniper-monitor', label: 'Кабала святош', show: 'Кабала святош', venue: 'МХТ · Афиша', kind: 'show' },
  { name: 'sniper-monitor-protasov', label: 'Протасов', show: 'Протасов', venue: 'МХТ · Афиша', kind: 'show' },
  { name: 'sniper-monitor-cycle2', label: 'Кабала святош — цикл 2', show: 'Кабала святош', venue: 'МХТ · Афиша', kind: 'show' },
  { name: 'sniper-monitor-gamlet', label: 'Гамлет', show: 'Гамлет', venue: 'Афиша · 5 ноября', kind: 'show', archived: true },
  { name: 'ton-browser-monitor', label: 'Обыкновенная смерть', show: 'Обыкновенная смерть', venue: 'Театр Наций', kind: 'show' },
  { name: 'ton-monitor', label: 'Театр Наций, HTTP-запасной', kind: 'service' },
  { name: 'intickets-monitor', label: 'Опера нищих', show: 'Опера нищих', venue: 'Театр Пушкина', kind: 'show' },
  { name: 'profticket-monitor', label: 'Новогодний лабиринт', show: 'Новогодний лабиринт', venue: 'Цирк Никулина', kind: 'show' },
  { name: 'profticket-browser-monitor', label: 'Profticket browser', kind: 'service' },
  { name: 'profticket-session-pool', label: 'Profticket session pool', kind: 'service' },
  { name: 'vakhtangov-monitor', label: 'Вахтангов', show: 'Онегин / Маскарад / Лир', venue: 'Вахтангов', kind: 'show' },
  { name: 'konserzh-monitor', label: 'Консьерж', show: 'Консьерж', venue: 'Современник', kind: 'show' },
  { name: 'sniper-monitor-wowcup', label: 'WOW CUP', show: 'WOW CUP', venue: 'Яндекс Билеты', kind: 'show' },
  { name: 'kassir-monitor', label: 'Дон Жуан', show: 'Дон Жуан', venue: 'Kassir', kind: 'show' },
  { name: 'bolshoi-monitor', label: 'Щелкунчик', show: 'Щелкунчик', venue: 'Большой театр', kind: 'show' },
  { name: 'sniper-payment-tracker', label: 'Трекер оплат', kind: 'service' },
  { name: 'sniper-watchdog', label: 'Сторож', kind: 'service' },
];

const QUIET_OK = new Set(['sniper-payment-tracker', 'kassir-monitor', 'sniper-watchdog']);
const SILENT_MS = 20 * 60 * 1000;

function lastLogLine(logPath) {
  if (!logPath) return '';
  try {
    const st = fs.statSync(logPath);
    const read = Math.min(4096, st.size);
    if (read <= 0) return '';
    const buf = Buffer.alloc(read);
    const fd = fs.openSync(logPath, 'r');
    try { fs.readSync(fd, buf, 0, read, st.size - read); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split('\n').map((s) => s.trim()).filter(Boolean);
    return (lines[lines.length - 1] || '').slice(0, 240);
  } catch {
    return '';
  }
}

function botHealth(proc) {
  const online = proc?.pm2_env?.status === 'online';
  if (!online) return 'down';
  if (QUIET_OK.has(proc.name)) return 'ok';
  const logPath = proc.pm2_env?.pm_out_log_path;
  try {
    const age = Date.now() - fs.statSync(logPath).mtimeMs;
    return age > SILENT_MS ? 'silent' : 'ok';
  } catch {
    return 'silent';
  }
}

function loadPm2() {
  for (const p of [
    '/usr/lib/node_modules/pm2/index.js',
    '/usr/local/lib/node_modules/pm2/index.js',
  ]) {
    try {
      return require(p);
    } catch {
      /* try next */
    }
  }
  try {
    return require('pm2');
  } catch {
    return null;
  }
}

/** Из‑под PM2 jlist красит warning ANSI (`\x1b[31m`) — первый `[` это не JSON. */
function parsePm2Jlist(stdout) {
  const raw = String(stdout || '');
  const s = raw.replace(/\u001b\[[0-9;]*m/g, '');
  const i = s.indexOf('[{');
  if (i < 0) throw new Error('pm2 jlist: нет JSON-массива');
  const j = s.lastIndexOf(']');
  if (j < i) throw new Error('pm2 jlist: обрезанный JSON');
  return JSON.parse(s.slice(i, j + 1));
}

function pm2JlistViaExec() {
  return new Promise((resolve, reject) => {
    execFile(
      'pm2',
      ['jlist'],
      {
        timeout: 15000,
        maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', PM2_SILENT: '1' },
      },
      (err, stdout, stderr) => {
        if (err) return reject(err);
        try {
          resolve(parsePm2Jlist(stdout || stderr || ''));
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

function pm2JlistViaApi() {
  const pm2 = loadPm2();
  if (!pm2) return Promise.reject(new Error('pm2 module not found'));
  return new Promise((resolve, reject) => {
    pm2.connect(true, (cerr) => {
      if (cerr) return reject(cerr);
      pm2.list((lerr, list) => {
        try {
          pm2.disconnect();
        } catch {
          /* ignore */
        }
        if (lerr) return reject(lerr);
        resolve(Array.isArray(list) ? list : []);
      });
    });
  });
}

async function pm2Jlist() {
  try {
    return await pm2JlistViaApi();
  } catch {
    return pm2JlistViaExec();
  }
}

function pm2Action(action, name) {
  return new Promise((resolve, reject) => {
    execFile('pm2', [action, name], { timeout: 20000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).slice(0, 300)));
      resolve(String(stdout || '') + String(stderr || '').slice(0, 500));
    });
  });
}

export const monitorRouter = express.Router();

// Статус всех мониторов.
monitorRouter.get('/', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const list = await pm2Jlist();
    const data = MONITORS.map((m) => {
      const p = list.find((x) => x.name === m.name);
      return {
        name: m.name,
        label: m.label,
        show: m.show || null,
        venue: m.venue || null,
        kind: m.kind || 'show',
        archived: !!m.archived,
        status: p ? p.pm2_env?.status : 'not_found',
        online: p?.pm2_env?.status === 'online',
        health: p ? botHealth(p) : 'down',
        restarts: p?.pm2_env?.restart_time || 0,
        uptime: p?.pm2_env?.pm_uptime || 0,
        lastLog: p ? lastLogLine(p.pm2_env?.pm_out_log_path) : '',
      };
    });
    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

// Старт / стоп / рестарт монитора.
monitorRouter.post('/:name/:action', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  const { name, action } = req.params;
  if (!MONITORS.some((m) => m.name === name)) return res.status(400).json({ error: 'неизвестный монитор' });
  let cmd;
  if (action === 'start' || action === 'restart') cmd = 'restart';
  else if (action === 'stop') cmd = 'stop';
  else return res.status(400).json({ error: 'действие: start|stop|restart' });
  try {
    const out = await pm2Action(cmd, name);
    res.json({ success: true, action: cmd, out });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});
