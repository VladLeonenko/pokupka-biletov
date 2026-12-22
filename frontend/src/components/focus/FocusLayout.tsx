import { ConfirmProvider } from './Confirm';
import { useEffect, useMemo, useState, PropsWithChildren } from 'react';
import {
  Box,
  CssBaseline,
  Dialog,
  DialogContent,
  DialogTitle,
  Drawer,
  ListItemButton,
  TextField,
  ThemeProvider,
  useMediaQuery,
} from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { NotificationsBell } from '@/components/common/NotificationsBell';
import { useThemeMode } from '@/theme/ThemeModeProvider';
import { Icon, IconName } from './Icon';
import { sectionTheme } from './sectionTheme';
import './focus.css';

type Link = { label: string; path: string; group: string };
const icons: Record<string, IconName> = {
  Главное: 'graph', Билеты: 'ticket', Продажи: 'people', Система: 'gear',
};
const defaults = ['/admin/orders', '/admin/getbilet/events', '/admin/chat'];

function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Optional preferences */
  }
}
function initialPins(): string[] {
  try {
    const raw = stored('admin_fav_nav');
    const pins = raw === null ? defaults : JSON.parse(raw);
    return Array.isArray(pins) ? pins : defaults;
  } catch {
    return defaults;
  }
}
export function FocusLayout({
  user,
  items,
  children,
}: PropsWithChildren<{ user: { role: string; name?: string; email: string }; items: Link[] }>) {
  const { mode, toggle } = useThemeMode();
  const muiTheme = useMemo(() => sectionTheme(mode), [mode]);
  const { pathname, search } = useLocation();
  const go = useNavigate();
  const mobile = useMediaQuery('(max-width:1050px)');
  const [mini, setMini] = useState(() => stored('focus.mini') === '1');
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [pins, setPins] = useState(initialPins);
  const compact = mini && !mobile;
  const theme = 'pcFocus ' + mode + (compact ? ' compact' : '');
  const links = items;
  const byPath = new Map(links.map(l => [l.path, l]));
  const active = byPath.get(pathname.replace(/\/+$/, '')) ||
    links.find(l => l.path !== '/admin' && pathname.startsWith(l.path + '/'));
  const related = pathname.match(/^\/admin\/(clients|funnels)(?:\/|$)/)?.[1];
  const current = related ? 'Продажи' : active?.group;
  const sections = [...new Set(items.map(item => item.group))];
  const shortcuts = pins.filter(path => byPath.has(path));
  const [expanded, expand] = useState<string | undefined>(current || 'Главное');
  useEffect(() => {
    setDrawer(false);
    setQuery(null);
    expand(current || 'Главное');
  }, [pathname, search, current]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
        e.preventDefault();
        setDrawer(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  function visit(path: string) {
    setDrawer(false);
    setQuery(null);
    go(path);
  }
  function resize(value: boolean) {
    setMini(value);
    save('focus.mini', value ? '1' : '0');
  }
  function pin(path: string) {
    const next = pins.includes(path) ? pins.filter((p) => p !== path) : [...pins, path];
    setPins(next);
    save('admin_fav_nav', JSON.stringify(next));
  }
  function group(label: string) {
    const icon = icons[label];
    const entries = items.filter(item => item.group === label);
    const open = expanded === label && !compact;
    return (
      <div key={label} className="pcGroup">
        <button
          className={'pf-nav ' + (label === current ? 'pf-active' : '')}
          aria-expanded={open}
          title={label}
          aria-label={label}
          onClick={() => {
            if (compact) resize(false);
            expand(open ? undefined : label);
          }}
        >
          <Icon name={icon} />
          {label}
          <Icon name="right" className="pf-end" />
        </button>
        <div className={'pf-subnav ' + (open ? 'open' : '')}>
          <div>
            {entries.map(link => {
              return (
                <div key={link.path} className="pcPair">
                  <button
                    tabIndex={open ? 0 : -1}
                    aria-current={link === active ? 'page' : undefined}
                    onClick={() => visit(link.path)}
                  >
                    {link.label}
                  </button>
                  <button
                    tabIndex={open ? 0 : -1}
                    className="pf-pin"
                    aria-label={'Быстрый доступ · ' + link.label}
                    aria-pressed={pins.includes(link.path)}
                    onClick={() => pin(link.path)}
                  >
                    {pins.includes(link.path) ? '★' : '☆'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }
  const name = user.name || user.email?.split('@')[0] || 'Администратор';
  const side = (
    <aside aria-label="Главное меню">
      <div className="pf-logo pf-flex">
        <button className="pf-brand" aria-label="Билетвсем" onClick={() => visit('/admin')}>
          {compact ? <Icon name="ticket" /> : <>Билет<span>всем</span></>}
        </button>
        <span className="pf-mob pf-end">
          <button className="pf-ico" aria-label="Закрыть" onClick={() => setDrawer(false)}>
            <Icon name="x" />
          </button>
        </span>
      </div>
      <div className="pf-section">Рабочее пространство</div>
      {sections.filter(label => label !== 'Система').map(group)}
      {shortcuts.length > 0 && (
        <>
          <div className="pf-sep" />
          <div className="pf-section">Быстрый доступ</div>
          {shortcuts.map((path) => {
            const l = byPath.get(path);
            if (!l) return null;
            const i = defaults.indexOf(path);
            const label = l.label;
            return (
              <button
                key={path}
                className="pf-nav pf-quick"
                aria-label={label}
                title={label}
                onClick={() => visit(path)}
              >
                <span className="pf-quickIcon">
                  <Icon name={i === 0 ? 'graph' : i === 1 ? 'ticket' : i === 2 ? 'mail' : 'layers'} />
                </span>
                <i className="pf-dot" style={{ color: ['#ff692e', '#58d6af', '#ffb46f'][i] || '#ff692e' }} />
                <span>{label}</span>
              </button>
            );
          })}
        </>
      )}
      <div className="pf-bottom">
        {sections.includes('Система') && group('Система')}
        <div className="pf-who pf-flex">
          <div className="pf-avatar">
            {name
              .split(/\s+/)
              .slice(0, 2)
              .map((x) => x[0])
              .join('')
              .toUpperCase()}
          </div>
          <div>
            <b>{name}</b>
            <small>{user.role === 'admin' ? 'Администратор' : 'Менеджер продаж'}</small>
          </div>
        </div>
      </div>
    </aside>
  );
  const found = links.filter((l) => l.label.toLowerCase().includes(query?.trim().toLowerCase() || ''));
  return (
    <ThemeProvider theme={muiTheme}>
      <div className={compact ? 'pcMini' : ''}>
        <CssBaseline />
        {mobile ? (
          <Drawer open={drawer} onClose={() => setDrawer(false)}>
            <div className={theme + ' show'}>{side}</div>
          </Drawer>
        ) : (
          <div className={theme}>{side}</div>
        )}
        <div className="pcWorkspace">
          <div className={theme + ' pcBar'}>
            <header className="pf-top pf-flex">
              <button
                className="pf-ico"
                aria-label={mobile ? 'Меню' : compact ? 'Развернуть меню' : 'Свернуть меню'}
                onClick={() => (mobile ? setDrawer(true) : resize(!mini))}
              >
                <Icon name={mobile ? 'menu' : 'collapse'} />
              </button>
              <b>
                Билетвсем<span className="pf-gold">.</span>
              </b>
              <span className="pf-site pf-flex">
                <Icon name="right" />
                {related === 'clients' ? 'Клиенты' : related === 'funnels' ? 'Воронки и задачи' : active?.label}
              </span>
              <button
                className="pf-search pf-end"
                aria-label="Поиск по разделам"
                onClick={() => setQuery('')}
              >
                <Icon name="search" />
                <span>Поиск по разделам</span>
                <kbd className="pf-end">⌘ K</kbd>
              </button>
              <div className="pf-flex">
                <a className="pf-ico" href="/" target="_blank" rel="noopener" aria-label="Открыть витрину" title="Открыть витрину">
                  <Icon name="site" />
                </a>
                <button
                  className="pf-ico"
                  aria-label={mode === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
                  onClick={toggle}
                >
                  <Icon name={mode === 'dark' ? 'sun' : 'moon'} />
                </button>
                <NotificationsBell />
              </div>
            </header>
          </div>
          <Box
            component="main"
            className={'pcInterior ' + mode}
            sx={{ minWidth: 0, overflowX: 'hidden' }}
          >
            <ConfirmProvider>{children}</ConfirmProvider>
          </Box>
        </div>
        <Dialog open={query !== null} onClose={() => setQuery(null)} fullWidth maxWidth="sm">
          <DialogTitle>Поиск по разделам</DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              fullWidth
              placeholder="Название раздела"
              value={query || ''}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && found[0]) visit(found[0].path);
              }}
            />
            {found.map((l) => (
              <ListItemButton key={l.path} onClick={() => visit(l.path)}>
                {l.label}
              </ListItemButton>
            ))}
            {!found.length && <p>Разделов не найдено</p>}
            {!query && (
              <>
                <ListItemButton component="a" href="/" target="_blank" rel="noopener">
                  Открыть сайт ↗
                </ListItemButton>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ThemeProvider>
  );
}
