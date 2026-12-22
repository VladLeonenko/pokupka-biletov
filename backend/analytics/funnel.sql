CREATE TABLE IF NOT EXISTS ticket_funnel (
  visit uuid NOT NULL,
  repertoire varchar(128) NOT NULL,
  slug varchar(200) NOT NULL,
  device text NOT NULL,
  channel text NOT NULL,
  event text NOT NULL,
  stage smallint NOT NULL,
  signal boolean NOT NULL,
  started timestamptz NOT NULL DEFAULT now(),
  touched timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit,repertoire,event)
);
CREATE INDEX IF NOT EXISTS ticket_funnel_started ON ticket_funnel(started);
CREATE INDEX IF NOT EXISTS ticket_orders_visit ON orders ((payment_metadata->>'ticketVisit'))
  WHERE payment_metadata->>'ticketVisit' IS NOT NULL;
