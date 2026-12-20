// Only idempotent public ticket reads use this retry policy. Never replay a booking.
export class TicketReadLimit extends Error {
  readonly retryAt: number;

  constructor(retryAt: number) {
    super('Временно не удалось загрузить данные о билетах.');
    this.retryAt = retryAt;
  }
}

export function checkTicketReadLimit(response: Response) {
  if (response.status !== 429) return;
  const header = response.headers.get('Retry-After')?.trim() || response.headers.get('RateLimit-Reset')?.trim();
  const now = Date.now();
  const until = header && /^\d+$/.test(header)
    ? now + Number(header) * 1000
    : Date.parse(header || '');
  throw new TicketReadLimit(Number.isFinite(until) ? Math.max(now + 1000, until) : now + 60000);
}

export function ticketRetryDelay(attempt: number, error: Error) {
  return error instanceof TicketReadLimit
    ? Math.max(1000, error.retryAt - Date.now() + 500)
    : Math.min(1000 * 2 ** attempt, 30000);
}
