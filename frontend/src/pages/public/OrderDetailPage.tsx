import { orderLabel, paymentLabel } from '@/components/focus/orderLabels';
import { SectionHeading } from '@/components/focus/Section';
import { useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Container, Typography, Button, Card, CardContent, Grid, CircularProgress, Chip } from '@mui/material';
import { ArrowBack } from '@mui/icons-material';
import { SeoMetaTags } from '@/components/common/SeoMetaTags';
import { getAdminOrder, getOrder, getOrderPaymentStatus } from '@/services/ecommerceApi';
import { reachMetrikaGoal } from '@/utils/yandexMetrika';
import { pushPurchase } from '@/utils/dataLayer';
import { reportPaidOrderToMetrika } from '@/services/ecommerceApi';
import { ensureYmClientId, getStoredYclid } from '@/utils/ymClient';
import { celebrateLogoPaid } from '@/components/tickets/TicketsSiteLogo';
import { formatOrderSeatLine } from '@/utils/formatOrderTicket';

type OrderDetailPageProps = {
  adminView?: boolean;
};

export function OrderDetailPage({ adminView = false }: OrderDetailPageProps) {
  const { orderNumber } = useParams<{ orderNumber: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const returnedFromPayment = searchParams.get('paid') === '1';

  const { data, isLoading } = useQuery({
    queryKey: ['order', orderNumber, adminView ? 'admin' : 'public'],
    queryFn: async () => {
      const num = orderNumber || '';
      const result = adminView ? await getAdminOrder(num) : await getOrder(num);
      return result.order;
    },
    enabled: !!orderNumber,
  });
  const order = data;

  const pollPayments =
    !!order &&
    order.paymentStatus === 'pending' &&
    !!(order.paymentProvider && order.paymentProvider !== 'manual');

  const { data: paymentPoll } = useQuery({
    queryKey: ['order-payment-status', orderNumber],
    queryFn: () => getOrderPaymentStatus(orderNumber || ''),
    enabled: !!orderNumber && pollPayments,
    refetchInterval: (query) =>
      ['paid', 'failed'].includes(query.state.data?.paymentStatus || '') ? false : 8000,
  });

  useEffect(() => {
    if (paymentPoll?.paymentStatus === 'paid' && orderNumber) {
      void queryClient.invalidateQueries({ queryKey: ['order', orderNumber] });
    }
  }, [paymentPoll?.paymentStatus, orderNumber, queryClient]);

  const purchaseGoalSent = useRef(false);
  useEffect(() => {
    if (adminView || !order || !orderNumber) return;
    const status = paymentPoll?.paymentStatus || order.paymentStatus;
    if (status !== 'paid') return;
    const storageKey = `ym_purchase_${orderNumber}`;
    try {
      if (sessionStorage.getItem(storageKey)) return;
    } catch {
      /* ignore */
    }
    if (purchaseGoalSent.current) return;
    purchaseGoalSent.current = true;

    const totalCents =
      typeof (order as any).totalCents === 'number'
        ? (order as any).totalCents
        : typeof (order as any).total === 'number'
          ? (order as any).total
          : undefined;
    const totalRub = totalCents != null ? totalCents / 100 : undefined;
    const products = (order.items || []).map((item: any, idx: number) => {
      const priceCents = item.priceCents ?? item.price_cents;
      return {
        id: String(item.productSlug || item.product_id || item.id || idx),
        name: String(item.product?.title || item.productTitle || 'Билет'),
        price: priceCents != null ? Number(priceCents) / 100 : undefined,
        quantity: item.quantity != null ? Number(item.quantity) : 1,
      };
    });
    celebrateLogoPaid();

    void (async () => {
      const ymClientId = await ensureYmClientId(4000);
      const yclid = getStoredYclid();
      let sent = false;
      try {
        const report = await reportPaidOrderToMetrika(orderNumber, {
          ymClientId: ymClientId || undefined,
          yclid: yclid || undefined,
        });
        sent = report.sent;
      } catch {
        sent = false;
      }
      pushPurchase(orderNumber, products, totalRub);
      if (!sent && typeof window.ym === 'function') {
        reachMetrikaGoal('purchase', {
          order_number: orderNumber,
          order_price: totalRub,
          currency: 'RUB',
        });
        // browserSent закрывает повтор. Без живого ClientID счётчик мог не уйти
        // (заглушка ym есть всегда), и Директ остаётся без конверсии.
        if (ymClientId) {
          try {
            await reportPaidOrderToMetrika(orderNumber, { browserSent: true });
          } catch {
            /* цель уже ушла из браузера */
          }
          sent = true;
        }
      }
      if (sent) {
        try {
          sessionStorage.setItem(storageKey, '1');
        } catch {
          /* ignore */
        }
      } else {
        purchaseGoalSent.current = false;
      }
    })();
  }, [adminView, order, orderNumber, paymentPoll?.paymentStatus]);

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  const pageSx = adminView
    ? { pb: 2, minHeight: 'auto' }
    : { bgcolor: '#fafafa', minHeight: '100vh', pb: 6 };

  const cardSx = adminView
    ? { mb: 2, borderRadius: 2 }
    : { mb: 2, borderRadius: '12px', border: '1px solid rgba(0,0,0,0.08)', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' };

  if (isLoading) {
    return (
      <Box sx={{ py: 8, display: 'flex', justifyContent: 'center', ...pageSx, minHeight: adminView ? '40vh' : '50vh' }}>
        <CircularProgress sx={{ color: adminView ? 'primary.main' : 'var(--neg-orange, #ff4e18)' }} />
      </Box>
    );
  }

  if (!order) {
    return (
      <Container maxWidth="sm" sx={{ py: 6, ...pageSx, minHeight: adminView ? 'auto' : '60vh' }}>
        <Typography variant="h5" sx={{ fontWeight: 800, color: adminView ? 'text.primary' : '#111', mb: 1 }}>
          Заказ не найден
        </Typography>
        <Typography sx={{ color: adminView ? 'text.secondary' : 'rgba(0,0,0,0.55)', mb: 2 }}>
          Проверьте ссылку или откройте список заказов в кабинете.
        </Typography>
        <Button
          variant="contained"
          onClick={() => navigate(adminView ? '/admin/orders' : '/account')}
          sx={{ bgcolor: 'var(--neg-orange, #ff4e18)', color: '#fff', fontWeight: 800 }}
        >
          {adminView ? 'К списку заказов' : 'В личный кабинет'}
        </Button>
      </Container>
    );
  }

  return (
    <>
      <SeoMetaTags
        title={`Заказ №${order.orderNumber}`}
        description={`Состав и статус заказа №${order.orderNumber}`}
        url={currentUrl}
        noindex={true}
      />
      <Box sx={pageSx} className={adminView ? 'bvOrder' : undefined}>
        <Container maxWidth="lg" sx={{ py: adminView ? 0 : { xs: 3, md: 4 }, px: adminView ? 0 : undefined }}>
          {adminView ? (
            <SectionHeading icon="doc" title={`Заказ №${order.orderNumber}`}
              detail={order.ticket?.eventTitle || 'Состав и расчёт заказа'}>
              {order.paymentStatus && (
                <Chip label={`Оплата · ${paymentLabel(order.paymentStatus)}`}
                  color={order.paymentStatus === 'paid' ? 'success' : order.paymentStatus === 'failed' ? 'error' : 'default'} />
              )}
              <Button variant="outlined" startIcon={<ArrowBack />} onClick={() => navigate('/admin/orders')}>
                К заказам
              </Button>
            </SectionHeading>
          ) : (
            <>
            <Button
              startIcon={<ArrowBack />}
              onClick={() => navigate(adminView ? '/admin/orders' : '/account')}
              sx={{ mb: 2, color: adminView ? 'text.secondary' : 'rgba(0,0,0,0.65)', fontWeight: 700, textTransform: 'none' }}
            >
              {adminView ? 'Назад к заказам' : 'Назад в личный кабинет'}
            </Button>

            <Typography
              variant="overline"
              sx={{
                letterSpacing: '0.2em',
                color: adminView ? 'primary.main' : 'var(--neg-orange, #ff4e18)',
                fontWeight: 800,
                display: 'block',
                mb: 1,
              }}
            >
              Заказ
            </Typography>
            <Typography
              variant="h1"
              sx={{
                fontSize: { xs: '1.5rem', md: '2rem' },
                fontWeight: 900,
                color: adminView ? 'text.primary' : '#111',
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                mb: 3,
              }}
            >
              №{order.orderNumber}
            </Typography>

            </>
          )}
          {!adminView && returnedFromPayment && order.paymentStatus === 'pending' ? (
            <Alert severity="info" sx={{ mb: 2 }}>
              Мы проверяем оплату. Обычно статус обновляется за несколько секунд, страницу можно не закрывать.
            </Alert>
          ) : null}

          {!adminView && order.paymentStatus === 'paid' ? (
            <Alert severity="success" sx={{ mb: 2 }}>
              Оплата прошла успешно. Подтверждение заказа и письмо для входа в личный кабинет отправляются на email.
            </Alert>
          ) : null}

          {!adminView && order.paymentStatus === 'failed' ? (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Оплата не прошла. Деньги не списаны, попробуйте оплатить другой картой или оформите заказ заново.
            </Alert>
          ) : null}

        <Grid container spacing={3}>
          <Grid item xs={12} md={8}>
            <Card variant={adminView ? 'outlined' : 'elevation'} elevation={adminView ? 0 : 1} sx={cardSx}>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2, fontWeight: 800 }}>
                  Позиции
                </Typography>
                {order.ticket && (order.ticket.eventTitle || order.ticket.seats.length > 0) ? (
                  <Box sx={{ mb: 2 }}>
                    {order.ticket.eventTitle ? (
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        {order.ticket.eventTitle}
                      </Typography>
                    ) : null}
                    {(order.ticket.venueLabel || order.ticket.sessionLabel) && (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                        {[order.ticket.venueLabel, order.ticket.sessionLabel].filter(Boolean).join(' · ')}
                      </Typography>
                    )}
                    <Box sx={{ display: 'grid', gap: 1 }}>
                      {order.ticket.seats.map((seat, idx) => (
                        <Box
                          key={`${seat.label}-${idx}`}
                          className={adminView ? 'bvSeat' : undefined}
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: seat.sector || seat.row || seat.seat ? '1.4fr 0.6fr 0.6fr' : '1fr',
                            gap: 1,
                            p: 1.25,
                            borderRadius: 1,
                            bgcolor: adminView ? 'action.selected' : 'action.hover',
                          }}
                        >
                          {seat.sector || seat.row || seat.seat ? (
                            <>
                              <Box>
                                <Typography variant="caption" color="text.secondary">Сектор</Typography>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>{seat.sector || '—'}</Typography>
                              </Box>
                              <Box>
                                <Typography variant="caption" color="text.secondary">Ряд</Typography>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>{seat.row || '—'}</Typography>
                              </Box>
                              <Box>
                                <Typography variant="caption" color="text.secondary">Место</Typography>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>{seat.seat || '—'}</Typography>
                              </Box>
                            </>
                          ) : (
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatOrderSeatLine(seat)}</Typography>
                          )}
                        </Box>
                      ))}
                    </Box>
                  </Box>
                ) : null}
                {order.items && order.items.length > 0 ? (
                  order.items.map((item: any, idx: number) => {
                    // Поддержка разных форматов данных: item.product?.title или item.productTitle
                    const productTitle = item.product?.title || item.productTitle || 'Позиция';
                    const priceCents = item.product?.priceCents || item.priceCents || null;
                    const currency = item.product?.currency || order.currency || 'RUB';
                    const quantity = item.quantity || 1;
                    
                    return (
                      <Box
                        key={idx}
                        sx={{
                          mb: 2,
                          pb: 2,
                          borderBottom: idx < order.items.length - 1 ? '1px solid' : 'none',
                          borderColor: 'divider',
                        }}
                      >
                        {order.ticket ? null : <Typography variant="subtitle1">{productTitle}</Typography>}
                        <Typography variant="body2" color="text.secondary">
                          Количество: {quantity} × {priceCents ? `${(priceCents / 100).toFixed(2)} ${currency}` : 'Цена по запросу'}
                        </Typography>
                        <Typography variant="body1" sx={{ mt: 1 }}>
                          Итого: {priceCents ? `${((priceCents * quantity) / 100).toFixed(2)} ${currency}` : 'Цена по запросу'}
                        </Typography>
                      </Box>
                    );
                  })
                ) : (
                  <Typography color="text.secondary">Позиций в заказе нет</Typography>
                )}
              </CardContent>
            </Card>
          </Grid>

          <Grid item xs={12} md={4}>
            <Card variant={adminView ? 'outlined' : 'elevation'} elevation={adminView ? 0 : 1} sx={cardSx}>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2, fontWeight: 800 }}>
                  {adminView ? 'Оплата и покупатель' : 'Заказ'}
                </Typography>
                <Box sx={{ mb: 2 }}>
                  <Typography variant="body2" color="text.secondary">Статус</Typography>
                  <Chip 
                    label={adminView && order.status ? orderLabel(order.status) : order.status || 'Новый'}
                    color={order.status === 'completed' || order.status === 'paid' ? 'success' : order.status === 'cancelled' ? 'error' : 'default'}
                    sx={{ mt: 0.5 }}
                  />
                </Box>
                {order.paymentStatus && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Оплата</Typography>
                    <Typography variant="body1">{adminView ? paymentLabel(order.paymentStatus) : order.paymentStatus}</Typography>
                    {pollPayments && paymentPoll?.remote?.state && (
                      <Typography variant="caption" color="text.secondary" display="block">
                        Поставщик: {paymentPoll.remote.state}
                      </Typography>
                    )}
                  </Box>
                )}
                {order.externalTickets && order.externalTickets.length > 0 && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      Билеты (идентификаторы у поставщика)
                    </Typography>
                    {order.externalTickets.map((t) => (
                      <Typography key={t.id} variant="body2" sx={{ fontFamily: 'monospace' }}>
                        {t.provider}: {t.externalTicketId}
                      </Typography>
                    ))}
                  </Box>
                )}
                {(order.totalCents != null || order.total != null) && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Итого</Typography>
                    <Typography variant="h6">
                      {(() => {
                        const cents = order.totalCents ?? order.total ?? 0;
                        return cents > 0 ? `${(cents / 100).toFixed(2)} ${order.currency || 'RUB'}` : 'Цена по запросу';
                      })()}
                    </Typography>
                  </Box>
                )}
                {order.customerName && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Имя</Typography>
                    <Typography variant="body1">{order.customerName}</Typography>
                  </Box>
                )}
                {order.customerEmail && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Email</Typography>
                    <Typography variant="body1">{order.customerEmail}</Typography>
                  </Box>
                )}
                {order.customerPhone && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Телефон</Typography>
                    <Typography variant="body1">{order.customerPhone}</Typography>
                  </Box>
                )}
                {order.fanId ? (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">FAN ID</Typography>
                    <Typography variant="body1" sx={{ fontFamily: 'monospace', letterSpacing: '0.04em' }}>
                      {order.fanId}
                    </Typography>
                  </Box>
                ) : null}
                {order.shippingAddress && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2" color="text.secondary">Адрес доставки</Typography>
                    <Typography variant="body1">{order.shippingAddress}</Typography>
                  </Box>
                )}
                {order.createdAt && (
                  <Box>
                    <Typography variant="body2" color="text.secondary">Дата создания</Typography>
                    <Typography variant="body1">
                      {new Date(order.createdAt).toLocaleString('ru-RU')}
                    </Typography>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
        </Grid>
        </Container>
      </Box>
    </>
  );
}

