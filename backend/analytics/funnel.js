const events = {
  view_event_page: 1, session_selected: 1, picker_click: 1, picker_target: 2,
  map_visible: 2, seat_selected: 3, add_to_cart: 4, checkout_start: 5, payment_redirect: 6,
};
const signals = {
  no_ticket_submit: 1, no_tickets: 1, offers_error: 1, map_error: 1,
  reserve_error: 3, hold_expired: 4, checkout_closed: 4, form_incomplete: 4,
  seats_unavailable: 5, payment_init_error: 5, checkout_error: 5, network_error: 5,
  promo_error: 4, payment_return_failed: 6,
};
export function validVisit(v) {
  return typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
}

export async function recordEvent(db, { visit, repertoire, slug, device, channel, event } = {}) {
  if (!validVisit(visit) || typeof repertoire !== 'string' || !/^[\w-]{1,128}$/.test(repertoire)
      || typeof slug !== 'string' || !/^[\w-]{1,200}$/.test(slug)
      || !['mobile','desktop'].includes(device)
      || !['ads','search','external','direct'].includes(channel)
      || typeof event !== 'string' || !(Object.hasOwn(events,event) || Object.hasOwn(signals,event))) return false;
  await db.query(`INSERT INTO ticket_funnel(visit,repertoire,slug,device,channel,event,stage,signal)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(visit,repertoire,event) DO UPDATE SET touched=now()`,
    [visit,repertoire,slug,device,channel,event,events[event] ?? signals[event],Object.hasOwn(signals,event)]);
  return true;
}

// One journey per tab visit and event card. First contact fixes the cohort.
// Orders override browser events, including when navigation aborted a beacon.
export async function funnelReport(db, from, to) {
  const {rows} = await db.query(`
    WITH journeys AS (
      SELECT visit,repertoire,(array_agg(slug ORDER BY started))[1] slug,
        (array_agg(device ORDER BY started))[1] device,(array_agg(channel ORDER BY started))[1] channel,
        max(stage) stage,max(touched) last_seen,
        (array_agg(event ORDER BY touched DESC) FILTER(WHERE signal AND event <> 'no_ticket_submit'))[1] reason,
        (array_agg(stage ORDER BY touched DESC) FILTER(WHERE signal AND event <> 'no_ticket_submit'))[1] at_stage,
        bool_or(event='no_ticket_submit') lead,
        bool_or(event='map_visible') map_seen, bool_or(event='session_selected') changed,
        bool_or(event='picker_click') clicked
      FROM ticket_funnel
      WHERE (visit,repertoire) IN (SELECT visit,repertoire FROM ticket_funnel
        WHERE started >= ($1::date::timestamp AT TIME ZONE 'Europe/Moscow')
          AND started < (($2::date+1)::timestamp AT TIME ZONE 'Europe/Moscow'))
      GROUP BY visit,repertoire
      HAVING min(started) >= ($1::date::timestamp AT TIME ZONE 'Europe/Moscow')
         AND min(started) < (($2::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')
      UNION ALL
      SELECT (payment_metadata->>'ticketVisit')::uuid, payment_metadata->>'repertoireId',
        payment_metadata->>'repertoireId', 'unknown', 'unknown', 5, max(created_at),
        NULL, NULL, false, false, false, false
      FROM orders o
      WHERE payment_metadata->>'ticketVisit' IS NOT NULL
        AND payment_metadata->>'ticketVisit' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        AND payment_metadata->>'repertoireId' ~ '^[a-zA-Z0-9_-]{1,128}$'
        AND NOT EXISTS (SELECT 1 FROM ticket_funnel f
          WHERE f.visit=(o.payment_metadata->>'ticketVisit')::uuid AND f.repertoire=o.payment_metadata->>'repertoireId')
      GROUP BY 1,2
      HAVING min(created_at) >= ($1::date::timestamp AT TIME ZONE 'Europe/Moscow')
         AND min(created_at) < (($2::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')
    ), steps AS (
      SELECT j.*,o.payment_status,o.bank,o.failure,o.linked,
        CASE WHEN o.paid THEN 7 WHEN o.bank THEN 6 WHEN o.payment_status IS NOT NULL THEN 5 ELSE j.stage END reached
      FROM journeys j LEFT JOIN LATERAL (
        SELECT payment_status, payment_checkout_url IS NOT NULL bank,
          payment_metadata->>'ticketFailure' failure,
          (payment_metadata ? 'ymClientId' OR payment_metadata ? 'yclid') linked,
          payment_status='paid' AND status NOT IN ('cancelled','refunded','failed')
            AND total_cents>0 AND currency='RUB' paid
        FROM orders WHERE payment_metadata->>'ticketVisit' IS NOT NULL
          AND payment_metadata->>'ticketVisit'=j.visit::text AND payment_metadata->>'repertoireId'=j.repertoire
        ORDER BY paid DESC NULLS LAST, created_at DESC LIMIT 1
      ) o ON true
    )
    SELECT slug,device,channel,reached,lead,map_seen,changed,clicked,linked,
      CASE WHEN reached=7 THEN 'paid'
        WHEN payment_status='failed' THEN coalesce(failure,'failed')
        WHEN payment_status='refunded' THEN 'refunded'
        WHEN last_seen > now()-interval '30 minutes' THEN 'active'
        WHEN lead AND reached<3 THEN 'no_ticket_submit'
        WHEN at_stage=reached THEN reason
        WHEN bank THEN 'unpaid'
        ELSE 'unknown' END outcome, count(*)::int n
    FROM steps GROUP BY 1,2,3,4,5,6,7,8,9,10`,[from,to]);
  return rows;
}
