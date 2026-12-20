import { expect, test } from 'vitest';
import { buildHeroSlides } from './buildHeroSlides';
import { FEATURED_HERO_REPERTOIRE_ID as rep } from './heroFeaturedEvent';

const kremlin = {
  id: 'other', publicSlug: 'schelkunchik-kremlevskiy-dvorets', title: 'Щелкунчик',
  venue: 'Кремлёвский дворец', bannerUrl: '/kremlin.jpg',
};
const bolshoi = {
  ...kremlin, id: rep + '::session', repertoireId: rep, publicSlug: 'schelkunchik-bolshoy',
  venue: 'Большой театр', bannerUrl: '/bolshoi.jpg', displayDate: '23.12', timeLabel: '19:00',
};

test('same titles at different venues stay independent in any order', () => {
  const slides = buildHeroSlides(undefined,[kremlin,bolshoi]);
  expect(slides[0]).toMatchObject({ticketHref:'/ticket/schelkunchik-bolshoy',imageUrl:'/bolshoi.jpg'});
  expect(slides[0].tags).toContain('23.12');
  expect(slides[1]).toMatchObject({ticketHref:'/ticket/schelkunchik-kremlevskiy-dvorets',imageUrl:'/kremlin.jpg'});
  expect(buildHeroSlides(undefined,[kremlin]).every(s=>s.imageUrl==='/kremlin.jpg' && s.ticketHref.includes('kremlevskiy'))).toBe(true);
  expect(buildHeroSlides(undefined,[])).toEqual([]);
});

test('bound CMS slides use the exact event, never a conflicting link or image',()=>{
  const slides=buildHeroSlides([{ticketId:'other',ctaHref:'/ticket/schelkunchik-bolshoy',imageUrl:'/wrong.jpg'}],[kremlin,bolshoi]);
  expect(slides[1]).toMatchObject({ticketHref:'/ticket/schelkunchik-kremlevskiy-dvorets',imageUrl:'/kremlin.jpg'});
});
