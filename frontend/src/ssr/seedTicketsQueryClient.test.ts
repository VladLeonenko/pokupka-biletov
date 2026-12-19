import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { repertoirePageKey } from '@/utils/repertoirePageKey';
import { seedTicketsQueries } from './seedTicketsQueryClient';

const session = '2035-01-02T19:00:00+03:00';
const data = { sessions: [{ eventDateTime: session }], offersMeta: { ssrOffersOmitted: true } };
const seed = { repertoirePage: { repertoireId: 'fixture', data } };

it('keeps the calendar under the default checkout key without seat inventory', () => {
  const qc = new QueryClient();
  seedTicketsQueries(qc, seed, '/ticket/fixture');
  expect(qc.getQueryData(['bilet-repertoire-page', 'fixture', 'markup-v2', '__default__'])).toEqual(data);
  expect(qc.getQueryData(repertoirePageKey('fixture', session))).toBeUndefined();
});

it('matches relative SSR and absolute hydration URLs without mixing sessions', () => {
  for (const base of ['', 'https://example.test']) {
    const qc = new QueryClient();
    seedTicketsQueries(qc, seed, base + '/ticket/fixture?eventDateTime=' + encodeURIComponent(session));
    expect(qc.getQueryData(repertoirePageKey('fixture', session))).toEqual(data);
    expect(qc.getQueryData(repertoirePageKey('fixture'))).toBeUndefined();
  }
});
