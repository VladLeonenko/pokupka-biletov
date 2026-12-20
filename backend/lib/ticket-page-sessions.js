import { ticketEventFacts } from './ticket-event-schema.js';
import { formatRuDateTimeHint } from '../services/eventTitleNarrative.js';
import { ticketInstant } from '../utils/ticketInstant.js';
import {
  buildOfferSessionsIndex, filterOffersPayloadBySession, pickDefaultOfferSession,
} from '../utils/offerSessionsIndex.js';

// Only detach the two generated schedule inserts from rewrite-event-bodies-v2.
// Dates in editorial prose (premieres, historical references) belong to the author.
function withoutScheduleInsert(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/Событие анонсировано на \d{1,2} [а-я]+ 20\d\d г\., \d\d:\d\d, площадка — /gu, 'Площадка — ')
    .replace(/Дата: \d{1,2} [а-я]+ 20\d\d г\., \d\d:\d\d\. Площадка: /gu, 'Площадка: ');
}

// The catalog subline describes a sample date, not necessarily this performance.
// Keep the original context untouched for other sessions and the repertoire cache.
function contextForPerformance(context, event) {
  if (!context) return context;
  const dated = event && ['https://schema.org/EventScheduled','https://schema.org/EventRescheduled'].includes(event.eventStatus);
  const when = dated ? formatRuDateTimeHint(event.startDate) : null;
  // Legacy catalog rows can include an extra standalone timestamp with a year.
  // A standalone stamp may precede a venue after a dash. Leave prose intact.
  const stamp = /^(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье),\s+\d{1,2}\s+[а-я]+(?:\s+20\d{2},|\s+в)\s+\d{1,2}:\d{2}[.\s]*(?:[—–-]\s+|$)/iu;
  const parts = (context.heroSubline || '').trim().split(/\s*·\s*/u)
    .map(bit => bit.replace(stamp, '').trim())
    .filter(bit => bit && bit !== '.');
  if (when) parts.unshift(when);
  return {
    ...context,
    heroSubline: parts.join(' · ') || null,
    heroLead: withoutScheduleInsert(context.heroLead),
    descriptionSnippet: withoutScheduleInsert(context.descriptionSnippet),
  };
}

// Work on a copy: the source payload may be shared by the repertoire cache.
// Only the public /page view is scoped here. Orders and reservations are independent.
export function ticketPageSessions({ context, offers, cache, hint }, now = Date.now()) {
  const status = String(context?.eventStatus ?? '').replace(/^https:\/\/schema.org\//, '');
  const contextTime = ticketInstant(context?.beginDateTime);
  const rows = Array.isArray(offers?.ResultData) ? offers.ResultData : [];
  const ResultData = rows.filter(row => {
    if (!row || offers.Success === false || row.IsSoldOut === true || row.isSoldOut === true) return false;
    const seats = row.SeatList ?? row.seatList;
    if (Array.isArray(seats) && !seats.some(seat => String(seat ?? '').trim())) return false;
    const raw = row.EventDateTime ?? row.eventDateTime ?? row.BeginDateTime ?? row.beginDateTime;
    const time = ticketInstant(raw);
    const undated = raw == null || !String(raw).trim() || raw === '_';
    if (!undated && !(time > now)) return false;
    if (undated && contextTime <= now) return false;
    if (status === 'EventCancelled' || status === 'EventPostponed') return false;
    if (status === 'EventRescheduled' && time !== contextTime) return false;
    return !context?.isSoldOut || (Number.isFinite(contextTime) && time !== contextTime && !undated);
  });
  const upcoming = { ...offers, ResultData };
  const sessions = buildOfferSessionsIndex(upcoming);
  const scopedToSession = pickDefaultOfferSession(sessions, hint, now);
  const offersPayload = scopedToSession ? filterOffersPayloadBySession(upcoming, scopedToSession) : upcoming;
  const seoEvent = ticketEventFacts({ context, sessions, offers: upcoming, cache, scopedToSession }, now);
  return { pageContext: contextForPerformance(context, seoEvent), sessions, scopedToSession, offersPayload, seoEvent, fullCount: ResultData.length };
}
