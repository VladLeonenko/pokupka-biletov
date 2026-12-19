import { QueryClient } from '@tanstack/query-core';
import { afterEach, expect, it, vi } from 'vitest';
import { catalogQuery } from './catalogQuery';
import { biletEventsLiteQueryKey, clearBiletMetaCache, dedupeBiletEventsByShow, fetchBiletEventsLite } from './biletPublicApi';

afterEach(() => {
  clearBiletMetaCache();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('shares the warm request with the page and isolates cities during a slow meta response', async () => {
  vi.stubEnv('VITE_GETBILET_PROTOCOL', '');
  let resolve!: (r: Response) => void;
  const meta = new Promise<Response>(done => { resolve = done; });
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/meta')) return meta;
    const params = new URL(url, 'http://fixture.invalid').searchParams;
    expect(params.get('limit')).toBe('2000');
    expect(params.get('view')).toBe('catalog');
    const city = params.get('cityId');
    calls.push(city!);
    return Response.json({ city });
  }));
  const client = new QueryClient();
  const warm = client.prefetchQuery(catalogQuery('10'));
  const first = client.fetchQuery(catalogQuery('10'));
  const next = client.fetchQuery(catalogQuery('20'));
  resolve(Response.json({ cityIdRequired: true }));
  await warm;
  expect(await first).toEqual({ city: '10' });
  expect(await next).toEqual({ city: '20' });
  expect(await client.fetchQuery(catalogQuery('10'))).toEqual({ city: '10' });
  expect(calls.sort()).toEqual(['10', '20']);
  client.clear();
});

it('does not send a city to REST v2', async () => {
  vi.stubEnv('VITE_GETBILET_PROTOCOL', 'rest_v2');
  const fetch = vi.fn(async (_url: string) => Response.json({ actions: [] }));
  vi.stubGlobal('fetch', fetch);
  expect(catalogQuery('10').queryKey).not.toEqual(biletEventsLiteQueryKey('10'));
  await catalogQuery('10').queryFn();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toMatch(/events-lite\?limit=2000&view=catalog$/);
  await fetchBiletEventsLite();
  expect(fetch.mock.calls[1][0]).toMatch(/events-lite\?limit=2000$/);
});

it('keeps the earliest session per show without reordering the source', () => {
  const events = [
    { id: 'a::2', title: 'Балет', isoDate: '2035-02-02T18:00:00+03:00' },
    { id: 'b::1', title: 'Футбол', isoDate: '2035-02-01T18:00:00+03:00' },
    { id: 'a::1', title: 'Балет', isoDate: '2035-02-01T17:00:00+03:00' },
  ];
  expect(dedupeBiletEventsByShow(events).map(e => e.id)).toEqual(['a::1', 'b::1']);
  expect(events.map(e => e.id)).toEqual(['a::2', 'b::1', 'a::1']);
});
