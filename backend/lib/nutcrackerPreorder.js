export const nutcrackerId = 'novogodniy-balet-chaykovskogo-2026-12';

// Old editorial paragraphs describe instant ticket delivery. Replace only the
// obsolete sentences for this production, leaving any new CMS copy intact.
export function preorderDescription(id, pack) {
  if (id !== nutcrackerId || !Array.isArray(pack?.sections)) return pack;
  let delta = 0;
  const sections = pack.sections.map((section) => {
    if (!Array.isArray(section.paragraphs)) return section;
    const paragraphs = section.paragraphs.map((text) => {
      if (typeof text !== 'string') return text;
      const updated = text
        .replace(
          'Можно взять партер середины, амфитеатр, места в первом ряду лож и балконов, ложу целиком или VIP-ряд у сцены: цены зависят от даты и времени, на сайте они финальные, без скрытых доплат у кассы.',
          'Гарантируем выбранный уровень мест, например партер или амфитеатр. Стараемся выкупить лучшие места с хорошим обзором. На балконах рассматриваем только первые ряды.',
        )
        .replace(
          'Семьям с детьми от шести лет и гостям Москвы: даты и зоны видны сразу, а электронный билет приходит на почту после оплаты.',
          'Семьям с детьми важно учесть, что заранее гарантировать места рядом нельзя.',
        )
        .replace(
          'Откройте нужную дату, отметьте зону на схеме Исторической сцены и укажите, сколько мест нужно. После оплаты на email придёт электронный билет — номера мест мы подтвердим в том же письме.',
          'На «Щелкунчика» действует предзаказ по предоплате. Предоплата не означает, что билеты уже выкуплены. Места станут известны только в случае успешного выкупа.',
        );
      delta += updated.length - text.length;
      return updated;
    });
    return { ...section, paragraphs };
  });
  return { ...pack, sections, totalChars: Math.max(0, (pack.totalChars ?? 0) + delta) };
}
