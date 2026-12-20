// The Nutcracker is sold directly from the site's fixed tariff table.
// Its publication date is not a supplier refresh timestamp. Fail closed on mixed feeds.
export function isNutcrackerCatalog(id, data) {
  const rows = data?.ResultData;
  return id === 'novogodniy-balet-chaykovskogo-2026-12' &&
    data?.Success === true && Array.isArray(rows) && rows.length > 0 &&
    rows.every(row => row?.LocalOffer === true && row.ManualOffer === true &&
      typeof row.Id === 'string' && row.Id.startsWith(id + '-') &&
      Number.isFinite(Number(row.AgentPrice)) && Number(row.AgentPrice) > 0);
}
