import { isNutcrackerPage, NUTCRACKER_ID, PREORDER_TERMS } from '@/utils/nutcrackerPreorder';
import { useState, useEffect, useRef, useMemo } from 'react';
import { Box, Paper, IconButton, TextField, Typography, Link, Button } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import CloseIcon from '@mui/icons-material/Close';
import ChatIcon from '@mui/icons-material/Chat';
import { sendClientMessage, getChatHistory, ChatMessage } from '@/services/chatApi';
import { getChatWidgetTheme } from '@/utils/ticketWidgetTheme';

const QUICK_QUESTIONS = [
  'Подобрать билеты',
  'Два места рядом',
  'Что посоветуете в театре?',
  'Где лучше сесть?',
  'Не пришёл билет',
  'Проблема с оплатой',
  'Хочу вернуть билет',
  'Позвать менеджера',
];

function generateSessionId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
}

function getSessionId(): string {
  let sessionId = sessionStorage.getItem('chatSessionId');
  if (!sessionId) {
    sessionId = generateSessionId();
    sessionStorage.setItem('chatSessionId', sessionId);
  }
  return sessionId;
}

interface ChatWidgetProps {
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
}

export function ChatWidget({ clientName, clientEmail, clientPhone }: ChatWidgetProps) {
  const prepaid = isNutcrackerPage(window.location.pathname);
  const th = useMemo(() => getChatWidgetTheme(true), []);
  const [isOpen, setIsOpen] = useState(false);
  // The consent banner and the cart are fixed above the mobile launcher.
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const banner = document.querySelector<HTMLElement>('[aria-labelledby="cookie-consent-title"]');
    const measure = () => {
      const rect = banner?.getBoundingClientRect();
      const panelWidth = isOpen ? 400 : 80;
      const cookies = rect?.height && rect.right > window.innerWidth - panelWidth
        ? window.innerHeight - rect.top : 0;
      setInset(Math.ceil(Math.max(cookies, parseFloat(document.body.style.paddingBottom) || 0)));
    };
    measure();
    const resize = banner && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (banner) resize?.observe(banner);
    const cart = new MutationObserver(measure);
    cart.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', measure);
    return () => {
      resize?.disconnect();
      cart.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isOpen]);
  const [chatId, setChatId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [sendFailed, setSendFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [sessionId] = useState<string>(getSessionId);
  const [name, setName] = useState(clientName || '');
  const seenCount = useRef(0);

  useEffect(() => {
    const savedChatId = sessionStorage.getItem(`chatId_${sessionId}`);
    const savedName = sessionStorage.getItem(`clientName_${sessionId}`);
    if (savedName) setName(savedName);
    if (savedChatId) {
      const id = parseInt(savedChatId, 10);
      if (Number.isFinite(id)) {
        setChatId(id);
        getChatHistory(id, sessionId).then((data) => setMessages(old => old.length ? old : data.messages)).catch(() => {});
      }
    }
  }, [sessionId]);

  useEffect(() => {
    if (!isOpen || !chatId) return;
    let cancelled = false;
    const tick = () => {
      getChatHistory(chatId, sessionId)
        .then((data) => {
          if (cancelled) return;
          const server = data.messages || [];
          const ids = new Set(server.map((m) => m.id));
          setMessages((prev) => {
            const extra = prev.filter((m) => !ids.has(m.id));
            return extra.length ? [...server, ...extra] : server;
          });
        })
        .catch(() => {});
    };
    const timer = window.setInterval(tick, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, chatId, sessionId]);

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: seenCount.current ? 'smooth' : 'auto' });
    seenCount.current = messages.length;
  }, [messages, isOpen]);

  const persistName = (value: string) => {
    const next = value.trim();
    setName(value);
    if (next) sessionStorage.setItem(`clientName_${sessionId}`, next);
  };

  const handleSend = async (preset?: string) => {
    const messageText = (preset ?? inputMessage).trim();
    if (!messageText || isLoading) return;
    setInputMessage('');
    setIsLoading(true);
    setSendFailed(false);
    const hint = new URLSearchParams(location.search).get('eventDateTime');
    const pageUrl = location.pathname + (hint ? '?eventDateTime=' + encodeURIComponent(hint) : '');
    try {
      const result = await sendClientMessage(
        sessionId,
        chatId,
        messageText,
        name.trim() || undefined,
        clientEmail,
        clientPhone,
        pageUrl,
        document.title
      );
      if (result.chatId !== chatId) {
        setChatId(result.chatId);
        sessionStorage.setItem(`chatId_${sessionId}`, String(result.chatId));
      }
      setMessages(prev => {
        const incoming = result.botResponse ? [result.message, result.botResponse] : [result.message];
        return [...new Map([...prev, ...incoming].map(m => [m.id, m])).values()].sort((a,b) => a.id - b.id);
      });
    } catch (error) {
      setSendFailed(true);
      setInputMessage(messageText);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) {
    return (
      <Box sx={{ position: 'fixed', bottom: inset + 20, right: 20, zIndex: 1000 }}>
        <IconButton
          onClick={() => setIsOpen(true)}
          aria-label="Открыть чат"
          sx={{
            bgcolor: th.fabBg,
            color: th.fabIcon,
            width: 60,
            height: 60,
            boxShadow: th.fabShadow,
            '&:hover': { bgcolor: th.accentHover },
          }}
        >
          <ChatIcon />
        </IconButton>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        position: 'fixed',
        bottom: { xs: inset + 12, sm: inset + 20 },
        right: { xs: 12, sm: 20 },
        width: { xs: 'calc(100vw - 24px)', sm: 380 },
        height: `min(640px, calc(100dvh - ${inset + 36}px))`,
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
      }}
    >
      <Paper sx={{ display: 'flex', flexDirection: 'column', height: '100%', borderRadius: 2, overflow: 'hidden' }}>
        <Box sx={{ bgcolor: th.headerBg, color: th.headerFg, p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Box>
            <Typography variant="h6" fontWeight="bold" lineHeight={1.2}>Билет Всем</Typography>
            <Typography variant="caption" sx={{ opacity: 0.9 }}>{prepaid ? 'Предзаказ и помощь с заказом' : 'Подбор билетов и помощь с заказом'}</Typography>
          </Box>
          <IconButton size="small" onClick={() => setIsOpen(false)} sx={{ color: th.headerFg }} aria-label="Закрыть чат">
            <CloseIcon />
          </IconButton>
        </Box>

        <Box sx={{ flex: 1, overflowY: 'auto', p: 2, bgcolor: th.threadBg, backgroundImage: th.threadGradient, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {messages.length === 0 ? (
            <Box>
              <Typography variant="body2" sx={{ color: th.emptyHint, mb: 1.5 }}>
                {prepaid ? PREORDER_TERMS : 'Я виртуальный консультант. Напишите название события или задайте вопрос о заказе.'}
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {(prepaid ? ['Как работает предзаказ?', 'Какой будет обзор?', 'Можно ли сесть рядом?', 'Я уже оплатил предзаказ', 'Позвать менеджера'] : QUICK_QUESTIONS).map((q) => (
                  <Button
                    key={q}
                    size="small"
                    variant="outlined"
                    disabled={isLoading}
                    onClick={() => handleSend(q)}
                    sx={{ justifyContent: 'flex-start', textTransform: 'none', borderColor: th.accent, color: th.accent }}
                  >
                    {q}
                  </Button>
                ))}
              </Box>
            </Box>
          ) : (
            messages.map((msg, index) => {
              const mine = msg.sender_type === 'client';
              const oldQuote = msg.sender_type === 'bot' && msg.metadata?.sales?.eventId === NUTCRACKER_ID &&
                ['offer', 'budget', 'count', 'alternative'].includes(msg.metadata.sales.step);
              const latestBot = !oldQuote && msg.sender_type === 'bot' && index === messages.length-1 && !isLoading;
              const links: {href:string; label:string}[] = latestBot ? msg.metadata?.links || [] : [];
              const suggestions: string[] = latestBot ? msg.metadata?.suggestions || [] : [];
              return (
                <Box key={msg.id} sx={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                  <Box
                    sx={{
                      maxWidth: mine ? '78%' : '95%', overflowWrap:'anywhere',
                      p: 1.5,
                      borderRadius: 2,
                      bgcolor: mine ? th.bubbleClientBg : th.bubbleOtherBg,
                      color: mine ? th.bubbleClientFg : th.bubbleOtherFg,
                      boxShadow: mine ? 'none' : th.bubbleOtherShadow,
                    }}
                  >
                    {msg.message_type === 'file' && msg.file_url ? (
                      <Link href={msg.file_url} target="_blank" rel="noopener noreferrer" sx={{ color: 'inherit' }}>
                        {msg.file_name || 'Файл'}
                      </Link>
                    ) : (
                      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: 'inherit' }}>{msg.message_text}</Typography>
                    )}
                    {oldQuote && <Typography variant="body2" sx={{ mt: 1, fontWeight: 700 }}>Уточнение. Предыдущий ответ не подтверждает наличие билетов. {PREORDER_TERMS}</Typography>}
                    {links.filter(link => /^\/(?:ticket\/[^/?#]+(?:\?eventDateTime=[^#]*)?|events)$/.test(link.href)).map(link => (
                      <Button key={link.href} href={link.href} fullWidth variant="contained" size="small"
                        sx={{ mt: 1, textTransform:'none', bgcolor:th.sendBg, color:th.sendFg }}>{link.label}</Button>
                    ))}
                    {suggestions.map(label => (
                      <Button key={label} size="small" variant="outlined" onClick={() => handleSend(label)}
                        sx={{ mt: 1, mr: 0.5, textTransform:'none', color:'inherit', borderColor:'currentColor' }}>{label}</Button>
                    ))}
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.5, opacity: 0.7, color: 'inherit' }}>
                      {msg.sender_type === 'bot' ? 'Консультант · ' : ''}{new Date(msg.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    </Typography>
                  </Box>
                </Box>
              );
            })
          )}
          {isLoading && <Typography role="status" variant="body2" sx={{color:th.emptyHint}}>Проверяю ваш запрос…</Typography>}
          {sendFailed && <Typography role="alert" variant="body2" color="error">Не удалось отправить. Попробуйте ещё раз.</Typography>}
          <div ref={messagesEndRef} />
        </Box>

        <Box sx={{ p: 1.5, borderTop: `1px solid ${th.inputBarBorder}`, bgcolor: th.inputBarBg, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <TextField
            size="small"
            placeholder="Как к вам обращаться"
            value={name}
            onChange={(e) => persistName(e.target.value)}
            sx={{
              '& .MuiInputBase-input': { color: th.inputFg },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: th.inputBorder },
            }}
          />
          <Box sx={{ display: 'flex', gap: 1 }}>
            <TextField
              fullWidth
              size="small"
              placeholder="Сообщение"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              disabled={isLoading}
              sx={{
                '& .MuiInputBase-root': { bgcolor: th.inputBg, borderRadius: '20px' },
                '& .MuiInputBase-input': { color: `${th.inputFg} !important` },
                '& .MuiOutlinedInput-notchedOutline': { borderColor: th.inputBorder },
                '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: th.inputBorderFocus },
              }}
            />
            <IconButton
              onClick={() => handleSend()}
              disabled={isLoading || !inputMessage.trim()}
              aria-label="Отправить"
              sx={{ bgcolor: th.sendBg, color: th.sendFg, '&:hover': { bgcolor: th.accentHover }, '&:disabled': { bgcolor: th.sendDisabled } }}
            >
              <SendIcon />
            </IconButton>
          </Box>
        </Box>
      </Paper>
    </Box>
  );
}
