import { createTheatreAI } from '../lib/theatreAI.js';
import { replyToClient } from '../lib/chatSalesReply.js';
import { publishedEvents, liveInventory } from '../services/chatTicketInventory.js';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../db.js';
import { requireAuth, requireAdminOrSalesManager } from '../middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Настройка multer для загрузки файлов
const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
const chatFilesDir = path.join(uploadsRoot, 'chat-files');

const storage = multer.diskStorage({
  destination: async function (_req, _file, cb) {
    try { await fs.mkdir(chatFilesDir, { recursive: true }); } catch {}
    cb(null, chatFilesDir);
  },
  filename: function (_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase() || '';
    const base = path.basename(file.originalname || 'file', ext).replace(/[^a-zA-Z0-9-_]+/g, '-').slice(0, 64) || 'file';
    cb(null, `${base}-${Date.now()}${ext}`);
  }
});

const upload = multer({ 
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

const theatreAI = process.env.TICKET_CHAT_AI === '0' ? null : createTheatreAI();

const TICKET_REPLIES = [
  {
    test: (t) => /не приш|не получил|где (?:мой |мои )?билет|нет письм|не приход|спам/.test(t),
    text: 'Электронный билет приходит на почту после успешной оплаты — обычно за несколько минут, иногда до 24 часов. Проверьте «Спам» и поиск по названию мероприятия.\n\nЕсли письма нет, напишите номер заказа и почту из оформления — оператор сверит оплату. Также: info@biletvsem.ru, +7 (995) 657-42-92 (ежедневно 10:00–20:00).',
  },
  {
    test: (t) => /возврат|вернуть|обмен|перенос|отмен/.test(t),
    text: 'Возврат зависит от организатора и правил мероприятия. Чем раньше заявление, тем выше шанс вернуть больше.\n\nНапишите номер заказа, мероприятие и причину — передадим в поддержку. Подробности: /returns. Почта: info@biletvsem.ru.',
  },
  {
    test: (t) => /уже оплат|оплатил|списал|не прошл|проблема с оплатой|не могу оплатить|где чек|платеж/.test(t),
    text: 'Если оплата прошла, билет уходит на почту из заказа. Если деньги списались, а письма нет — пришлите номер заказа или почту и примерное время оплаты.\n\nЕсли статус платежа неясен, дождитесь проверки перед повторной оплатой.',
  },
  {
    test: t => /переоформ|сменить фио|ошибка в имени/.test(t),
    text: 'Укажите номер заказа. Менеджер уточнит, можно ли изменить данные. Не отправляйте в чат документы или данные карты.',
  },
];

function ticketReply(text) {
  return TICKET_REPLIES.find(item => item.test(text))?.text;
}

// Публичный эндпоинт для отправки сообщений от клиента (без авторизации)
router.post('/public/send', async (req, res) => {
  try {
    const { sessionId, chatId, message, clientName, clientEmail, clientPhone, pageUrl, pageTitle } = req.body;
    if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 200)
      return res.status(400).json({ error: 'Missing session' });
    if (typeof message !== 'string' || !message.trim() || message.length > 4000) {
      return res.status(400).json({ error: 'Empty message' });
    }

    let chat = null;

    // Приоритет 1: Ищем чат по sessionId (уникален для каждой вкладки браузера)
    if (sessionId) {
      const sessionChatResult = await pool.query('SELECT * FROM chats WHERE session_id = $1 ORDER BY created_at DESC LIMIT 1', [sessionId]);
      if (sessionChatResult.rows.length > 0) {
        chat = sessionChatResult.rows[0];
      }
    }

    if (chatId && String(chat?.id) !== String(chatId)) return res.status(404).json({ error: 'Chat not found' });

    if (!chat) {
      const chatResult = await pool.query(
        `INSERT INTO chats (client_name, client_email, client_phone, source, status, session_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [clientName || null, clientEmail || null, clientPhone || null, 'website', 'active', sessionId || null]
      );
      chat = chatResult.rows[0];
    } else if (clientName || clientEmail || clientPhone) {
      const updated = await pool.query(
        `UPDATE chats SET
           client_name = COALESCE(NULLIF($2, ''), client_name),
           client_email = COALESCE(NULLIF($3, ''), client_email),
           client_phone = COALESCE(NULLIF($4, ''), client_phone),
           updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [chat.id, clientName || null, clientEmail || null, clientPhone || null]
      );
      chat = updated.rows[0] || chat;
    }

    const meta = {};
    if (typeof pageUrl === 'string' && /^\/(?![\/\\])/.test(pageUrl)) meta.pageUrl = pageUrl.slice(0,500);
    if (pageTitle) meta.pageTitle = String(pageTitle).slice(0, 200);

    const messageResult = await pool.query(
      `INSERT INTO chat_messages (chat_id, sender_type, message_text, message_type, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING *`,
      [chat.id, 'client', String(message).trim(), 'text', Object.keys(meta).length ? JSON.stringify(meta) : null]
    );

    await pool.query(
      `UPDATE chats SET last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [chat.id]
    );

    const sent = messageResult.rows[0];
    const botResponse = await replyToClient(pool, sent, {
      catalog: publishedEvents, inventory: liveInventory, support: ticketReply, predict: theatreAI?.predict,
    }).catch(() => {
      console.warn('[chat] Не удалось сохранить ответ консультанта');
      return null;
    });
    try {
      const { createNotification } = await import('./notifications.js');
      const sales = botResponse?.metadata?.sales;
      const urgent = sales?.step === 'manager' || /беру|берем|берём|готов.*купить|оформляем/i.test(message);
      await createNotification({
        userId: 0,
        type: 'new_chat_message',
        title: urgent ? 'Нужен ответ менеджера' : 'Новое сообщение в чате',
        message: [sales?.title, message].filter(Boolean).join(' · ').slice(0,160),
        linkUrl: `/admin/chat/${chat.id}`,
        relatedEntityType: 'chat',
        relatedEntityId: chat.id
      });
    } catch {
      console.warn('[chat] Не удалось создать уведомление');
    }

    res.json({
      success: true,
      chatId: chat.id,
      message: messageResult.rows[0],
      botResponse: botResponse || null
    });
  } catch (error) {
    console.warn('[chat] Не удалось отправить сообщение');
    res.status(500).json({ error: 'Ошибка отправки' });
  }
});

// Получить историю чата (публичный, для клиента)
router.get('/public/:chatId', async (req, res) => {
  try {
    const { chatId } = req.params;
    const result = await pool.query(
      'SELECT id, status FROM chats WHERE id=$1 AND session_id=$2', [chatId, req.get('X-Session-Id')]);
    if (!result.rowCount) return res.status(404).json({ error: 'Chat not found' });
    const messages = await pool.query(
      'SELECT * FROM chat_messages WHERE chat_id=$1 ORDER BY id ASC', [chatId]);
    res.json({ chat:result.rows[0], messages:messages.rows });
  } catch (error) {
    console.error('[chat] Error fetching chat:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить или создать чат для клиента (публичный)
router.post('/public/get-or-create', async (req, res) => {
  try {
    const { sessionId, clientEmail, clientPhone, clientName } = req.body;

    if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 200)
      return res.status(400).json({ error: 'Missing session' });
    let { rows:[chat] } = await pool.query('SELECT * FROM chats WHERE session_id=$1 ORDER BY id DESC LIMIT 1', [sessionId]);
    if (!chat) {
      const chatResult = await pool.query(
        `INSERT INTO chats (client_name, client_email, client_phone, source, status, session_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [clientName || null, clientEmail || null, clientPhone || null, 'website', 'active', sessionId || null]
      );
      chat = chatResult.rows[0];
    }

    res.json({ chat });
  } catch (error) {
    console.error('[chat] Error getting or creating chat:', error);
    res.status(500).json({ error: error.message });
  }
});

// ========== АДМИНСКИЕ ЭНДПОИНТЫ (требуют авторизации) ==========

// Загрузить файл для чата (админ) - ДОЛЖЕН БЫТЬ ПЕРЕД ВСЕМИ МАРШРУТАМИ С :chatId
// Используем более специфичный путь, чтобы избежать конфликтов
router.post('/:chatId/upload', requireAuth, requireAdminOrSalesManager, upload.single('file'), async (req, res) => {
  try {
    const { chatId } = req.params;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const chatCheck = await pool.query('SELECT id FROM chats WHERE id = $1', [chatId]);
    if (chatCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const fileUrl = `/uploads/chat-files/${file.filename}`;
    const fileSize = file.size;

    res.json({
      url: fileUrl,
      filename: file.originalname,
      size: fileSize,
      type: file.mimetype
    });
  } catch (error) {
    console.error('[chat] Error uploading file:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить список чатов (для админа/менеджера)
router.get('/', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      status = '',
      search = '',
      assignedTo = '',
      includeEmpty = ''
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (status) {
      conditions.push(`c.status = $${paramIndex}`);
      params.push(status);
      paramIndex++;
    }

    if (assignedTo) {
      conditions.push(`c.assigned_to = $${paramIndex}`);
      params.push(parseInt(assignedTo));
      paramIndex++;
    }

    if (search) {
      conditions.push(`(
        c.client_name ILIKE $${paramIndex} OR
        c.client_email ILIKE $${paramIndex} OR
        c.client_phone ILIKE $${paramIndex} OR
        EXISTS (
          SELECT 1 FROM chat_messages sm
          WHERE sm.chat_id = c.id AND sm.message_text ILIKE $${paramIndex}
        )
      )`);
      params.push(`%${search}%`);
      paramIndex++;
    }

    if (includeEmpty !== '1' && includeEmpty !== 'true') {
      conditions.push(`EXISTS (SELECT 1 FROM chat_messages mx WHERE mx.chat_id = c.id AND mx.sender_type = 'client')`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Получаем общее количество
    const countResult = await pool.query(
      `SELECT COUNT(*) as total FROM chats c ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].total);

    // Получаем чаты с информацией о последнем сообщении и количестве непрочитанных
    const result = await pool.query(
      `SELECT 
        c.*,
        (SELECT COUNT(*)::int FROM chat_messages cm WHERE cm.chat_id = c.id AND cm.sender_type = 'client' AND cm.is_read = FALSE) as unread_count,
        (SELECT COUNT(*)::int FROM chat_messages cm WHERE cm.chat_id = c.id AND cm.sender_type = 'client') as message_count,
        (SELECT message_text FROM chat_messages cm WHERE cm.chat_id = c.id ORDER BY cm.created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM chat_messages cm WHERE cm.chat_id = c.id ORDER BY cm.created_at DESC LIMIT 1) as last_message_time,
        (SELECT cm.metadata->>'pageUrl' FROM chat_messages cm WHERE cm.chat_id = c.id AND cm.sender_type = 'client' AND cm.metadata ? 'pageUrl' ORDER BY cm.created_at DESC LIMIT 1) as page_url,
        (SELECT cm.metadata->>'pageTitle' FROM chat_messages cm WHERE cm.chat_id = c.id AND cm.sender_type = 'client' AND cm.metadata ? 'pageTitle' ORDER BY cm.created_at DESC LIMIT 1) as page_title,
        (
          SELECT COUNT(*)::int FROM orders o
          WHERE (
            (c.client_email IS NOT NULL AND o.customer_email IS NOT NULL AND lower(o.customer_email) = lower(c.client_email))
            OR (
              c.client_phone IS NOT NULL
              AND length(regexp_replace(COALESCE(c.client_phone, ''), '\\D', '', 'g')) >= 10
              AND length(regexp_replace(COALESCE(o.customer_phone, ''), '\\D', '', 'g')) >= 10
              AND right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 10) = right(regexp_replace(c.client_phone, '\\D', '', 'g'), 10)
            )
          )
        ) as orders_count,
        COALESCE(u.name, u.email) as assigned_to_name,
        COALESCE(cl.total_orders, 0) as total_orders,
        COALESCE(cl.total_revenue_cents, 0) as total_revenue_cents
      FROM chats c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN clients cl ON c.client_id = cl.id
      ${whereClause}
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.created_at DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
      [...params, parseInt(limit), offset]
    );

    res.json({
      chats: result.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('[chat] Error fetching chats:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить чат с сообщениями (для админа/менеджера)
router.get('/:chatId', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const { chatId } = req.params;
    const chatWhere = 'c.id = $1';
    const chatParams = [chatId];
    const chatResult = await pool.query(
      `SELECT 
        c.*,
        COALESCE(u.name, u.email) as assigned_to_name,
        COALESCE(cl.total_orders, 0) as total_orders,
        COALESCE(cl.total_revenue_cents, 0) as total_revenue_cents
      FROM chats c
      LEFT JOIN users u ON c.assigned_to = u.id
      LEFT JOIN clients cl ON c.client_id = cl.id
      WHERE ${chatWhere}`,
      chatParams
    );

    if (chatResult.rows.length === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const messagesResult = await pool.query(
      `SELECT 
        cm.*,
        COALESCE(u.name, u.email) as sender_name
      FROM chat_messages cm
      LEFT JOIN users u ON cm.sender_id = u.id
      WHERE cm.chat_id = $1
      ORDER BY cm.created_at ASC`,
      [chatId]
    );

    // Помечаем сообщения как прочитанные
    await pool.query(
      `UPDATE chat_messages SET is_read = TRUE WHERE chat_id = $1 AND sender_type = 'client' AND is_read = FALSE`,
      [chatId]
    );

    const chat = chatResult.rows[0];
    const page = [...messagesResult.rows].reverse().find(m => m.sender_type === 'client' && m.metadata?.pageUrl);
    chat.page_url = page?.metadata.pageUrl;
    chat.page_title = page?.metadata.pageTitle;
    res.json({ chat, messages: messagesResult.rows });
  } catch (error) {
    console.error('[chat] Error fetching chat:', error);
    res.status(500).json({ error: error.message });
  }
});

// Отправить сообщение от админа/менеджера
router.post('/:chatId/messages', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const { chatId } = req.params;
    const { message, messageType = 'text', fileUrl, fileName, fileSize } = req.body;
    const userId = req.user.id;

    const chatCheck = await pool.query('SELECT id FROM chats WHERE id = $1', [chatId]);
    if (chatCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const result = await pool.query(
      `INSERT INTO chat_messages (chat_id, sender_type, sender_id, message_text, message_type, file_url, file_name, file_size)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [chatId, 'admin', userId, message || null, messageType, fileUrl || null, fileName || null, fileSize || null]
    );

    // Обновляем last_message_at в чате
    await pool.query(
      `UPDATE chats SET last_message_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [chatId]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error('[chat] Error sending admin message:', error);
    res.status(500).json({ error: error.message });
  }
});

// Назначить чат админу/менеджеру
router.put('/:chatId/assign', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const { chatId } = req.params;
    const { userId } = req.body;
    const currentUserId = req.user.id;

    // Если userId не указан, назначаем на текущего пользователя
    const assignTo = userId || currentUserId;

    const result = await pool.query(
      `UPDATE chats SET assigned_to = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [assignTo, chatId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('[chat] Error assigning chat:', error);
    res.status(500).json({ error: error.message });
  }
});

// Изменить статус чата
router.put('/:chatId/status', requireAuth, requireAdminOrSalesManager, async (req, res) => {
  try {
    const { chatId } = req.params;
    const { status } = req.body;

    const validStatuses = ['active', 'closed', 'archived'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const result = await pool.query(
      `UPDATE chats SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, chatId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('[chat] Error updating chat status:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;

