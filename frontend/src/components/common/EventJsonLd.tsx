import { useEffect } from 'react';
import type { TicketEventFacts } from '@/services/biletPublicApi';
import { getSiteBaseUrl, SITE_BRAND } from '@/config/site';

type Props = {
  name: string;
  description?: string | null;
  url: string;
  image?: string | null;
  pending: boolean;
  facts?: TicketEventFacts | null;
  venueName?: string | null;
  venueAddress?: string | null;
};

/** schema.org Event + AggregateOffer для /ticket/* */
export function EventJsonLd({
  name,
  description,
  url,
  image,
  pending,
  facts,
  venueName,
  venueAddress,
}: Props) {
  useEffect(() => {
    const serverScript = document.getElementById('event-jsonld');
    return () => serverScript?.remove();
  }, []);

  useEffect(() => {
    const scriptId = 'event-jsonld';
    // Keep the single SSR node until /page resolves. Never publish placeholder offers.
    if (pending) return;
    document.getElementById(scriptId)?.remove();
    if (!facts || !(Date.parse(facts.startDate) > Date.now())) return;

    const siteUrl = getSiteBaseUrl();
    const imageUrl = image
      ? image.startsWith('http')
        ? image
        : `${siteUrl}${image.startsWith('/') ? '' : '/'}${image}`
      : undefined;

    const location =
      venueName || venueAddress
        ? {
            '@type': 'Place',
            name: venueName || undefined,
            address: venueAddress
              ? { '@type': 'PostalAddress', streetAddress: venueAddress, addressCountry: 'RU' }
              : undefined,
          }
        : undefined;

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name,
      description: description?.trim() || name,
      url,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      ...facts,
      organizer: { '@type': 'Organization', name: SITE_BRAND, url: siteUrl },
      ...(facts.offers ? { offers: { ...facts.offers, url } } : {}),
      ...(imageUrl ? { image: [imageUrl] } : {}),
      ...(location ? { location } : {}),
    };

    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    // Older API versions may still send only the performance fields.
    script.text = JSON.stringify(facts['@type'] === 'Event' ? facts : jsonLd);
    document.head.appendChild(script);

    // Long-lived tabs must not leave an expired InStock in the document.
    let timer: number;
    const expire = () => {
      const remaining = Date.parse(facts.startDate) - Date.now();
      if (remaining <= 0) script.remove();
      else timer = window.setTimeout(expire, Math.min(remaining, 2_147_483_647));
    };
    expire();
    return () => {
      window.clearTimeout(timer);
      script.remove();
    };
  }, [name, description, url, image, pending, facts, venueName, venueAddress]);

  return null;
}
