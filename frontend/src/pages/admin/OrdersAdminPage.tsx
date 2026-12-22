import { orderLabel, paymentLabel } from '@/components/focus/orderLabels';
import { SectionHeading } from '@/components/focus/Section';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  LinearProgress,
  Alert,
  Link,
  Tooltip,
} from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listAdminOrders, updateOrderStatus, type AdminOrder } from '@/services/ecommerceApi';
import { formatOrderSeatLine } from '@/utils/formatOrderTicket';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { useToast } from '@/components/common/ToastProvider';

const STATUS_COLORS: Record<string, 'default' | 'warning' | 'success' | 'error' | 'info'> = {
  pending: 'warning',
  paid: 'success',
  processing: 'info',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'error',
};

export default function OrdersAdminPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [anchorEl, setAnchorEl] = useState<{ el: HTMLElement; order: AdminOrder } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminOrders'],
    queryFn: listAdminOrders,
  });

  const updateMutation = useMutation({
    mutationFn: ({ orderNumber, status, paymentStatus }: { orderNumber: string; status?: string; paymentStatus?: string }) =>
      updateOrderStatus(orderNumber, { status, paymentStatus }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminOrders'] });
      setAnchorEl(null);
      showToast('Статус обновлён', 'success');
    },
    onError: (e: Error) => showToast(e.message || 'Ошибка', 'error'),
  });

  const orders = data?.orders || [];
  const [query, setQuery] = useState('');
  const [payment, setPayment] = useState('all');
  const term = query.trim().toLowerCase();
  const filtered = orders.filter(order => {
    if (payment === 'paid' && order.paymentStatus !== 'paid') return false;
    if (payment === 'other' && order.paymentStatus === 'paid') return false;
    return !term || [order.orderNumber, order.ticket?.eventTitle, order.ticket?.venueLabel,
      ...(order.items || []).map(item => item.productTitle)]
      .some(value => String(value ?? '').toLowerCase().includes(term));
  });

  const formatCents = (cents: number) => `${Math.round(cents / 100).toLocaleString('ru-RU')} ₽`;
  const itemsSummary = (items: AdminOrder['items']) =>
    items?.map((i) => `${i.productTitle} ×${i.quantity}`).join(', ') || '—';

  return (
    <Box sx={{ p: 0 }}>
      <SectionHeading icon="doc" title="Заказы" detail={data ? `Показано ${filtered.length} из ${orders.length}` : undefined}>
        <Link
          component="button"
          variant="body2"
          onClick={() => navigate('/admin/funnels')}
          sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
        >
          Воронка продаж →
        </Link>
      </SectionHeading>

      <div className="bvTools">
        <TextField size="small" type="search" label="Номер, событие или площадка"
          sx={{ flex: '1 1 270px' }} value={query} onChange={e => setQuery(e.target.value)} />
        <ToggleButtonGroup size="small" exclusive aria-label="Статус оплаты" value={payment}
          onChange={(_, next) => { if (next) setPayment(next); }}>
          <ToggleButton value="all">Все</ToggleButton>
          <ToggleButton value="paid">Оплачены</ToggleButton>
          <ToggleButton value="other">Остальные</ToggleButton>
        </ToggleButtonGroup>
      </div>
      {isLoading && <LinearProgress sx={{ mb: 2 }} />}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Не удалось загрузить заказы
        </Alert>
      )}

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>№ / Дата</TableCell>
              <TableCell>Клиент</TableCell>
              <TableCell>Места</TableCell>
              <TableCell align="right">Сумма</TableCell>
              <TableCell>Статус</TableCell>
              <TableCell>Оплата</TableCell>
              <TableCell align="right" />
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.length === 0 && !isLoading && !error && (
              <TableRow>
                <TableCell colSpan={7} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                  <ShoppingCartIcon sx={{ fontSize: 48, opacity: 0.3, mb: 1, display: 'block', mx: 'auto' }} />
                  {orders.length ? 'Нет заказов по выбранным условиям' : 'Заказов пока нет'}
                </TableCell>
              </TableRow>
            )}
            {filtered.map((order) => (
              <TableRow key={order.id} hover>
                <TableCell>
                  <Typography variant="body2" fontWeight={600}>
                    {order.orderNumber}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {order.createdAt ? format(new Date(order.createdAt), 'dd.MM.yyyy HH:mm', { locale: ru }) : '—'}
                  </Typography>
                </TableCell>
                <TableCell>
                  <Box>
                    <Typography variant="body2">{order.customerName || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {order.customerEmail || '—'}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {order.customerPhone || '—'}
                    </Typography>
                    {order.fanId ? (
                      <Chip
                        label={`FAN ID: ${order.fanId}`}
                        size="small"
                        sx={{ mt: 0.5, bgcolor: 'rgba(255,78,24,0.12)', color: '#c45c2a', fontSize: '0.7rem', fontFamily: 'monospace' }}
                      />
                    ) : order.notes?.includes('FAN ID') ? (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                        {order.notes}
                      </Typography>
                    ) : null}
                    {order.charityPreference && order.charityPreference.length > 0 ? (
                      <Chip
                        label={order.charityPreference.map((a) => `${a.fund_name} ${a.percent}%`).join(' + ')}
                        size="small"
                        sx={{ mt: 0.5, bgcolor: 'rgba(76,175,80,0.15)', color: 'success.main', fontSize: '0.7rem' }}
                      />
                    ) : (
                      <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mt: 0.5 }}>
                        Нет пожеланий по фонду
                      </Typography>
                    )}
                    {order.clientId && (
                      <Link
                        component="button"
                        variant="caption"
                        onClick={() => navigate(`/admin/clients/${order.clientId}`)}
                        sx={{ display: 'block', mt: 0.5, textDecoration: 'none' }}
                      >
                        Клиент →
                      </Link>
                    )}
                  </Box>
                </TableCell>
                <TableCell sx={{ maxWidth: 420, whiteSpace: 'normal' }}>
                  {order.ticket ? (
                    <Box>
                      <Typography variant="body2" fontWeight={600}>
                        {order.ticket.eventTitle || itemsSummary(order.items)}
                      </Typography>
                      {(order.ticket.venueLabel || order.ticket.sessionLabel) && (
                        <Typography variant="caption" color="text.secondary" display="block">
                          {[order.ticket.venueLabel, order.ticket.sessionLabel].filter(Boolean).join(' · ')}
                        </Typography>
                      )}
                      {order.ticket.seats.map((seat, idx) => (
                        <Typography key={`${order.id}-seat-${idx}`} variant="caption" display="block" sx={{ mt: 0.25 }}>
                          {formatOrderSeatLine(seat)}
                        </Typography>
                      ))}
                    </Box>
                  ) : (
                    <Typography variant="caption">{itemsSummary(order.items)}</Typography>
                  )}
                </TableCell>
                <TableCell align="right">
                  <Typography fontWeight={600}>{formatCents(order.totalCents)}</Typography>
                </TableCell>
                <TableCell>
                  <Chip label={orderLabel(order.status)} size="small" color={STATUS_COLORS[order.status] || 'default'} />
                </TableCell>
                <TableCell>
                  <Chip label={paymentLabel(order.paymentStatus)} size="small" color={order.paymentStatus === 'paid' ? 'success' : 'default'} />
                </TableCell>
                <TableCell align="right">
                  <Tooltip title="Открыть заказ">
                    <IconButton size="small" onClick={() => window.open(`/admin/orders/${order.orderNumber}`, '_blank')}>
                      <OpenInNewIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <IconButton aria-label="Изменить статус заказа" size="small" onClick={(e) => setAnchorEl({ el: e.currentTarget, order })}>
                    <MoreVertIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Menu
        MenuListProps={{ 'aria-label': 'Изменить статус заказа' }}
        anchorEl={anchorEl?.el}
        open={!!anchorEl}
        onClose={() => setAnchorEl(null)}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
      >
        <Typography component="li" role="presentation" sx={{ px: 2, py: 1, color: 'text.secondary', fontSize: 13 }}>
          Заказ №{anchorEl?.order.orderNumber}
        </Typography>
        <MenuItem onClick={() => updateMutation.mutate({ orderNumber: anchorEl!.order.orderNumber, status: 'processing' })}>
          В обработке
        </MenuItem>
        <MenuItem onClick={() => updateMutation.mutate({ orderNumber: anchorEl!.order.orderNumber, status: 'paid', paymentStatus: 'paid' })}>
          Оплачен
        </MenuItem>
        <MenuItem onClick={() => updateMutation.mutate({ orderNumber: anchorEl!.order.orderNumber, status: 'shipped' })}>
          Отправлен
        </MenuItem>
        <MenuItem onClick={() => updateMutation.mutate({ orderNumber: anchorEl!.order.orderNumber, status: 'delivered' })}>
          Доставлен
        </MenuItem>
        <MenuItem onClick={() => updateMutation.mutate({ orderNumber: anchorEl!.order.orderNumber, status: 'cancelled' })}>
          Отменён
        </MenuItem>
      </Menu>
    </Box>
  );
}
