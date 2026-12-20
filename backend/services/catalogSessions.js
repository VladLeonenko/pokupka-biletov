import { ticketInstant } from '../utils/ticketInstant.js';

function dateOf(row) {
  return row.EventDateTime ?? row.eventDateTime ?? row.beginDateTimeISO ??
    row.startDateTime ?? row.BeginDateTime ?? row.beginDateTime;
}

function start(row) {
  return ticketInstant(dateOf(row));
}

function active(row) {
  const status = String(row.EventStatus ?? row.eventStatus ?? '').split('/').pop();
  return status !== 'EventCancelled' && status !== 'EventPostponed' &&
    row.IsSoldOut !== true && row.isSoldOut !== true;
}

// The same show can have one series card or already expanded performance rows.
// Read dates once from the local offer cache, never call a supplier per show.
export async function restoreCatalogSessions(actions, pool, now = Date.now()) {
  const groups = new Map();
  for (const row of actions) {
    const id = String(row.RepertoireId ?? row.repertoireId ?? row.Id ?? row.id ?? '').trim();
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  const ids = [];
  const replaced = new Set();
  for (const [id, cards] of groups) {
    const hasFuture = cards.some(card => start(card) > now);
    if (hasFuture) {
      // The public day filter alone would otherwise keep an earlier show today.
      for (const card of cards) if (start(card) <= now) replaced.add(card);
    }
    if (!hasFuture || cards.some(c => !c.vitrineRowId && !c.VitrineRowId)) ids.push(id);
  }
  if (!ids.length) return actions.filter(row => !replaced.has(row));
  const { rows } = await pool.query(
    `SELECT o.repertoire_external_id AS id, o.payload_json, e.manual_offers_json
       FROM getbilet_repertoire_offers_cache o
       LEFT JOIN getbilet_events e ON e.getbilet_external_id = o.repertoire_external_id
      WHERE o.repertoire_external_id = ANY($1::text[])`, [ids]);
  const extra = [];
  for (const { id, payload_json: offers, manual_offers_json: manual } of rows) {
    const cards = groups.get(id);
    if (!cards?.length) continue;
    const template = cards.find(c => !c.vitrineRowId && !c.VitrineRowId) ?? cards[0];
    const status = String(template.EventStatus ?? template.eventStatus ?? '').split('/').pop();
    if (['EventCancelled', 'EventPostponed', 'EventRescheduled'].includes(status)) continue;
    const stages = new Set(cards.map(c => c.stageId ?? c.StageId).filter(Boolean));
    const known = new Set(cards.map(start));
    const initialCount = known.size;
    const source = offers?.Success !== false && Array.isArray(offers?.ResultData) ? offers.ResultData : [];
    for (const offer of [...source, ...(Array.isArray(manual) ? manual : [])]) {
      if (!offer || !active(offer)) continue;
      const seats = offer.SeatList ?? offer.seatList;
      if (!Array.isArray(seats) || !seats.some(s => String(s ?? '').trim())) continue;
      const time = start(offer);
      if (!(time > now) || known.has(time)) continue;
      const stage = offer.stageId ?? offer.StageId;
      if (stage && stages.size && !stages.has(stage)) continue;
      if (stages.size > 1 && !stage) continue;
      const card = stage ? cards.find(c => (c.stageId ?? c.StageId) === stage) ?? template : template;
      const dt = dateOf(offer);
      extra.push({
        ...card, Id: id, RepertoireId: id, vitrineRowId: id + '::' + dt,
        EventDateTime: dt, beginDateTime: dt, beginDateTimeISO: dt, startDateTime: dt,
        IsSoldOut: false, isSoldOut: false,
      });
      known.add(time);
    }
    if (known.size > initialCount) {
      for (const c of cards) if (start(c) <= now) replaced.add(c);
    }
  }
  return actions.filter(row => !replaced.has(row)).concat(extra);
}

// Keep one performance in the small home feed even on busy days.
export function homeCatalogSlice(sorted, limit, now = Date.now()) {
  // Unlike the calendar, the rotating banner must not advertise a show already underway.
  const upcoming = sorted.filter(row => {
    const time = start(row);
    return !Number.isFinite(time) || time > now;
  });
  const result = upcoming.slice(0, Math.max(1, limit));
  const featured = upcoming.find(row => (row.repertoireId || row.id?.split('::')[0]) === 'novogodniy-balet-chaykovskogo-2026-12');
  if (featured && !result.includes(featured)) result[result.length - 1] = featured;
  return result;
}
