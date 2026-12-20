import { consult, handoff } from './ticketConsultant.js';

// Never wait on the supplier while holding a row lock.
export async function replyToClient(db, client, services, timeoutMs = 4500) {
  const {
    rows: [chat],
  } = await db.query(
    `
    SELECT c.id, (
      SELECT metadata->'sales' FROM chat_messages
      WHERE chat_id=c.id AND sender_type='bot' AND created_at > now()-interval '2 hours'
      ORDER BY id DESC LIMIT 1
    ) AS previous FROM chats c
    WHERE c.id=$1 AND c.status='active' AND c.assigned_to IS NULL
      AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE chat_id=c.id AND sender_type='admin')
      AND (SELECT max(id) FROM chat_messages WHERE chat_id=c.id)=$2`,
    [client.chat_id, client.id],
  );
  if (!chat) return null;
  let timer, answer;
  try {
    answer = await Promise.race([
      consult({
        ...services,
        message: client.message_text,
        pageUrl: client.metadata?.pageUrl,
        previous: chat.previous || {},
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Timeout')), timeoutMs);
      }),
    ]);
  } catch {
    answer = handoff(chat.previous || {}, 'Сейчас не могу проверить варианты.');
  } finally {
    clearTimeout(timer);
  }
  if (!answer) return null;
  const connection = await db.connect();
  try {
    await connection.query('BEGIN');
    const lock = await connection.query(
      "SELECT id FROM chats WHERE id=$1 AND status='active' AND assigned_to IS NULL FOR UPDATE",
      [client.chat_id],
    );
    let row;
    if (lock.rowCount) {
      const result = await connection.query(
        `
        INSERT INTO chat_messages(chat_id,sender_type,message_text,message_type,is_bot_message,metadata)
        SELECT $1,'bot',$3,'text',true,$4::jsonb
        WHERE (SELECT max(id) FROM chat_messages WHERE chat_id=$1)=$2
        RETURNING *`,
        [
          client.chat_id,
          client.id,
          answer.text,
          {
            sales: answer.state,
            links: answer.links,
            suggestions: answer.suggestions,
            replyTo: client.id,
          },
        ],
      );
      row = result.rows[0];
    }
    await connection.query('COMMIT');
    return row || null;
  } catch (error) {
    await connection.query('ROLLBACK');
    throw error;
  } finally {
    connection.release();
  }
}
