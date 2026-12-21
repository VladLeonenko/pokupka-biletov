import pool from '../ticketDb.js';
import mainPool from '../db.js';
import { processTicketPriceAlerts } from '../services/ticketPriceAlerts.js';

try {
  const result = await processTicketPriceAlerts({ forceRefresh: true });
  console.log('[ticket-alerts]', JSON.stringify(result));
  if (result.errors) process.exitCode = 1;
} catch (error) {
  console.error('[ticket-alerts]', error?.code || 'failed');
  process.exitCode = 1;
} finally {
  await Promise.all([...new Set([pool, mainPool])].map(p => p.end()));
}
