// GetBilet also sends Moscow wall times without a UTC offset.
export function ticketInstant(value) {
  const raw = String(value ?? '').trim();
  const match = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/.exec(raw);
  if (!match) return NaN;
  const day = Date.parse(match[1]);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return NaN;
  return Date.parse(match[3] ? raw : raw + '+03:00');
}
