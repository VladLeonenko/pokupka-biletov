import { afterEach, expect, it, vi } from 'vitest';
import { clearBiletMetaCache, getBiletMeta } from './biletPublicApi';

afterEach(() => {
  clearBiletMetaCache();
  vi.unstubAllGlobals();
});

it('shares a pending catalog configuration across callers', async () => {
  const fetch = vi.fn(async () => Response.json({ protocol: 'rest_v2', restV2: true }));
  vi.stubGlobal('fetch', fetch);
  const values = await Promise.all([getBiletMeta(), getBiletMeta(), getBiletMeta()]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(values.every(value => value.restV2)).toBe(true);
  await getBiletMeta();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('does not repopulate the cache with an old response after clearing it', async () => {
  let finish!: (value: Response) => void;
  vi.stubGlobal('fetch', vi.fn()
    .mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json({ protocol: 'new' })));
  const old = getBiletMeta();
  clearBiletMetaCache();
  expect((await getBiletMeta()).protocol).toBe('new');
  finish(Response.json({ protocol: 'old' }));
  await old;
  expect((await getBiletMeta()).protocol).toBe('new');
});
