import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, LinearProgress, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { getTicketFunnel, type FunnelRow } from '@/services/cmsApi';

const stages = ['Карточка', 'Схема или список мест', 'Выбор билета', 'Форма заказа', 'Нажатие «Перейти к оплате»', 'Ссылка на оплату', 'Оплачено'];
const reasons: Record<string,string> = {
  no_ticket_submit: 'Оставили заявку', no_tickets: 'Нет доступных билетов', offers_error: 'Сбой загрузки предложений',
  map_error: 'Сбой загрузки схемы', reserve_error: 'Не удалось закрепить места', hold_expired: 'Истекло время брони',
  checkout_closed: 'Закрыли форму', form_incomplete: 'Закрыли незаполненную форму', seats_unavailable: 'Места недоступны',
  payment_init_error: 'Не получена ссылка на оплату', network_error: 'Ошибка сети', promo_error: 'Промокод не принят',
  checkout_error: 'Ошибка оформления', payment_return_failed: 'Возврат с неуспешной оплаты',
  REJECTED: 'Банк отклонил платёж', CANCELED: 'Платёж отменён', DEADLINE_EXPIRED: 'Истёк срок оплаты',
  failed: 'Платёж не прошёл', refunded: 'Возврат', unpaid: 'Нет подтверждения оплаты', unknown: 'Причина неизвестна',
};
const sum = (rows: FunnelRow[]) => rows.reduce((s,r) => s + r.n, 0);
const pct = (n: number, total: number) => total ? (100*n/total).toLocaleString('ru-RU',{maximumFractionDigits:1}) + '%' : '—';

export function TicketFunnel({params}: {params: Record<string,string | undefined>}) {
  const {data,isError,refetch,isFetching} = useQuery({
    queryKey: ['ticket-funnel', params], queryFn: () => getTicketFunnel(params), refetchInterval: 120000,
  });
  const [device,setDevice] = useState('');
  const [channel,setChannel] = useState('');
  const [card,setCard] = useState('');
  const rows = (data?.rows || []).filter(r => (!device || r.device === device) &&
    (!channel || r.channel === channel) && r.slug.includes(card.trim().toLowerCase()));
  const active = sum(rows.filter(r => r.outcome === 'active'));
  const finished = rows.filter(r => r.outcome !== 'active');
  const total = sum(finished);
  const paid = sum(finished.filter(r => r.reached === 7));
  return <Paper sx={{p:{xs:2,md:3},borderRadius:3}}>
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Typography variant="h6" fontWeight={700}>Воронка покупки билетов</Typography>
      <Button disabled={isFetching} onClick={() => void refetch()}>Обновить</Button>
    </Stack>
    {isError && <Alert severity="warning">Отчёт не обновился. Проверьте подключение.</Alert>}
    {!data && isFetching && <LinearProgress />}
    {data && <>
      <Typography variant="body2" color="text.secondary">{data.from} — {data.to} · МСК · {total} завершённых визитов · {active} ещё активны</Typography>
      <Stack direction={{xs:'column',md:'row'}} gap={1.5} my={2}>
        <TextField size="small" select fullWidth label="Экран" value={device} onChange={e=>setDevice(e.target.value)}>
          <MenuItem value="">Все экраны</MenuItem><MenuItem value="mobile">До 767 px</MenuItem><MenuItem value="desktop">От 768 px</MenuItem>
        </TextField>
        <TextField size="small" select fullWidth label="Источник" value={channel} onChange={e=>setChannel(e.target.value)}>
          <MenuItem value="">Все источники</MenuItem><MenuItem value="search">Поиск</MenuItem><MenuItem value="ads">Реклама</MenuItem>
          <MenuItem value="external">Другие сайты</MenuItem><MenuItem value="direct">Прямой или неизвестный</MenuItem>
        </TextField>
        <TextField size="small" fullWidth label="Часть адреса карточки" value={card} onChange={e=>setCard(e.target.value)} />
      </Stack>
      {!total ? <Alert severity="info">За этот период и с этими фильтрами пока нет завершённых визитов.</Alert> : <>
        <Typography fontWeight={700} mb={1}>Оплатили заказ — {paid} из {total} ({pct(paid,total)})</Typography>
        {stages.map((label,i) => {
          const n = sum(finished.filter(r=>r.reached >= i+1));
          const stops = finished.filter(r=>r.reached === i+1 && i<6);
          const loss = sum(stops);
          const counts = new Map<string,number>();
          for (const r of stops) counts.set(r.outcome,(counts.get(r.outcome)||0)+r.n);
          return <Box key={label} py={1.2}>
            <Stack direction="row" gap={1} justifyContent="space-between">
              <Typography variant="body2" fontWeight={600}>{i+1}. {label}</Typography>
              <Typography variant="body2" whiteSpace="nowrap">{n} · {pct(n,total)}</Typography>
            </Stack>
            <LinearProgress variant="determinate" value={100*n/total} color={i===6?'success':'primary'} sx={{my:0.7,height:8,borderRadius:4}} />
            {loss>0 && <Typography variant="body2" color="text.secondary">
              <strong>Не продолжили — {loss} ({pct(loss,n)})</strong> · {Array.from(counts).sort((a,b)=>b[1]-a[1]).map(([k,v])=>(reasons[k]||reasons.unknown)+' — '+v).join(' · ')}
            </Typography>}
          </Box>;
        })}
        <Typography variant="body2" my={1}>Меняли дату — {sum(finished.filter(r=>r.changed))} · Нажали «Выбрать места» — {sum(finished.filter(r=>r.clicked))} · Видели схему — {sum(finished.filter(r=>r.map_seen))} · Оставили заявку — {sum(finished.filter(r=>r.lead))}</Typography>
        {paid>0 && <Typography variant="body2" mb={1}>Оплаты без ClientID и yclid Метрики — {sum(finished.filter(r=>r.reached===7 && r.linked===false))}. В общей конверсии сайта они учтены.</Typography>}
        <details><summary style={{cursor:'pointer'}}>Карточки по числу визитов без оплаты</summary>
          <Box maxHeight={280} overflow="auto">
            {Array.from(finished.reduce((m,r)=>m.set(r.slug,(m.get(r.slug)||0)+(r.reached<7?r.n:0)),new Map<string,number>())).sort((a,b)=>b[1]-a[1]).map(([slug,n])=>
              <Button key={slug} onClick={()=>setCard(slug)} sx={{textTransform:'none',display:'block',overflowWrap:'anywhere'}}>{slug} · {n}</Button>)}
          </Box>
        </details>
      </>}
      <Typography component="p" variant="caption" color="text.secondary" mt={2}>
        Один визит на карточку в пределах вкладки. Через 30 минут без событий визит считается завершённым. Этапы считаются по самой дальней точке, включая пропущенные шаги. Оплата берётся из заказов. Если события браузера не дошли, учитывается заказ с кодом визита. Ссылка не подтверждает открытие банка. Последнее событие на этапе подсказывает возможную причину ухода. Заявки могут пересекаться с покупками.
      </Typography>
    </>}
  </Paper>;
}
