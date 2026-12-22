import { registerCard, ticketEvent, ticketVisit } from '@/utils/ticketFunnel';
import { NUTCRACKER_ID, PREORDER_TERMS } from '@/utils/nutcrackerPreorder';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogContent, IconButton, TextField, FormControlLabel, Checkbox } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useMutation } from '@tanstack/react-query';
import { checkoutBiletTickets, validateBiletTicketPromo } from '@/services/biletPublicApi';
import { referralCheckoutFields } from '@/utils/referral';
import { ensureYmClientId } from '@/utils/ymClient';
import { reachMetrikaGoal } from '@/utils/yandexMetrika';
import { FAN_ID_NOTICE, isValidFanId, isFanIdRequiredForRepertoire, normalizeFanId } from '@/utils/fanIdRequiredEvents';
import { TicketHoldTimer } from '@/components/tickets/TicketHoldTimer';
import { isTicketHoldActive, type TicketSeatHoldState } from '@/utils/ticketSeatHold';
import {
  peekPendingCheckoutPromo,
  PROMO_CODE_APPLIED_EVENT,
} from '@/utils/promoPopupVisitor';
import styles from './TicketPurchaseDialog.module.css';

export type TicketPurchaseDialogProps = {
  open: boolean;
  onClose: () => void;
  repertoireId: string;
  offerId: string;
  seats: string[];
  offerSelections?: Array<{ offerId: string; seats: string[] }>;
  seatLabels?: string[];
  eventTitle: string;
  /** Сумма до промокода, ₽ */
  baseTotalRub: number;
  /** Дата и время сеанса (из оффера), одна строка */
  sessionLabel?: string | null;
  /** Краткий тизер описания (как на странице события) */
  descriptionLead?: string | null;
  venueLabel?: string | null;
  requiresFanId?: boolean;
  /** Zone-preorder (Большой): нужны паспортные данные, менеджер свяжется. */
  requiresPassportManager?: boolean;
  hold?: TicketSeatHoldState | null;
  onHoldExpired?: () => void;
};

export const PASSPORT_MANAGER_NOTICE =
  'Для билетов Большого театра потребуются паспортные данные. После оплаты с вами свяжется наш менеджер, чтобы уточнить данные и подтвердить места в выбранной зоне.';

const fieldSx = {
  '& .MuiOutlinedInput-root': { borderRadius: '2px' },
  '& .MuiInputLabel-root': { fontSize: '0.875rem' },
};

export function TicketPurchaseDialog({
  open,
  onClose,
  repertoireId,
  offerId,
  seats,
  offerSelections,
  seatLabels,
  eventTitle,
  baseTotalRub,
  sessionLabel,
  descriptionLead,
  venueLabel = null,
  requiresFanId = false,
  requiresPassportManager = false,
  hold = null,
  onHoldExpired,
}: TicketPurchaseDialogProps) {
  const requiresFanIdEffective = useMemo(
    () => requiresFanId || isFanIdRequiredForRepertoire(repertoireId),
    [requiresFanId, repertoireId],
  );
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [fanId, setFanId] = useState('');
  const [promo, setPromo] = useState('');
  const prepaid = repertoireId === NUTCRACKER_ID;
  const [promoHint, setPromoHint] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoFinalRub, setPromoFinalRub] = useState<number | null>(null);
  const [promoDiscountRub, setPromoDiscountRub] = useState<number | null>(null);
  const [isGift, setIsGift] = useState(false);
  const [giftRecipientName, setGiftRecipientName] = useState('');
  const [giftRecipientEmail, setGiftRecipientEmail] = useState('');
  const [giftMessage, setGiftMessage] = useState('');

  const [holdExpired, setHoldExpired] = useState(false);

  useEffect(() => {
    if (!open) {
      setHoldExpired(false);
      setIsGift(false);
      setGiftRecipientName('');
      setGiftRecipientEmail('');
      setGiftMessage('');
      return;
    }
    setHoldExpired(!isTicketHoldActive(hold));
  }, [open, hold]);

  useEffect(() => {
    if (!open) return;
    registerCard(repertoireId, eventTitle, venueLabel);
    ticketEvent(repertoireId, 'add_to_cart', location.pathname.startsWith('/ticket/'));
    if (holdExpired) ticketEvent(repertoireId, 'hold_expired');
  }, [open, repertoireId, eventTitle, venueLabel, holdExpired]);

  const base = useMemo(
    () => (Number.isFinite(baseTotalRub) ? Math.max(0, baseTotalRub) : 0),
    [baseTotalRub],
  );

  useEffect(() => {
    if (!open) return;
    setPromoHint(null);
    setPromoFinalRub(null);
    setPromoDiscountRub(null);
    const pending = peekPendingCheckoutPromo();
    if (pending) setPromo(pending);
  }, [open, base]);

  useEffect(() => {
    const onPromo = (ev: Event) => {
      const detail = (ev as CustomEvent<{ code?: string }>).detail;
      const next = detail?.code?.trim();
      if (next) setPromo(next.toUpperCase());
    };
    window.addEventListener(PROMO_CODE_APPLIED_EVENT, onPromo);
    return () => window.removeEventListener(PROMO_CODE_APPLIED_EVENT, onPromo);
  }, []);

  useEffect(() => {
    if (!open) return;
    const code = promo.trim();
    if (!code) {
      setPromoHint(null);
      setPromoFinalRub(null);
      setPromoDiscountRub(null);
      return;
    }
    const t = window.setTimeout(() => {
      validateBiletTicketPromo(code, base, {
        repertoireId,
        venueLabel: venueLabel || undefined,
      })
        .then((r) => {
          if (!r.ok) {
            ticketEvent(repertoireId, 'promo_error');
            setPromoHint({ ok: false, text: r.error || 'Недоступен' });
            setPromoFinalRub(null);
            setPromoDiscountRub(null);
            return;
          }
          setPromoHint({ ok: true, text: 'Промокод учтён' });
          setPromoFinalRub(r.finalRub ?? null);
          setPromoDiscountRub(r.discountRub ?? null);
        })
        .catch((e: Error) => {
          setPromoHint({ ok: false, text: e.message || 'Ошибка проверки' });
          setPromoFinalRub(null);
          setPromoDiscountRub(null);
        });
    }, 450);
    return () => clearTimeout(t);
  }, [promo, base, open, repertoireId, venueLabel]);

  const displayFinalRub = promoFinalRub != null ? promoFinalRub : base;

  const checkoutMut = useMutation({
    mutationFn: async () => {
      await ensureYmClientId();
      return checkoutBiletTickets({
        ticketVisit: ticketVisit(repertoireId),
        offerId,
        seats,
        offerSelections,
        repertoireId,
        eventTitle,
        customerName: fullName.trim(),
        customerPhone: phone.trim(),
        customerEmail: email.trim(),
        promoCode: promo.trim() || undefined,
        venueLabel: venueLabel || undefined,
        fanId: requiresFanIdEffective ? normalizeFanId(fanId) : undefined,
        heldGetbiletOrderIds: hold?.getbiletOrderIds,
        heldMakeData: hold?.makeData,
        sessionLabel: sessionLabel ?? undefined,
        seatLabels: seatLabels?.length ? seatLabels : undefined,
        gift: isGift
          ? {
              isGift: true,
              recipientEmail: giftRecipientEmail.trim(),
              recipientName: giftRecipientName.trim() || undefined,
              message: giftMessage.trim() || undefined,
            }
          : undefined,
        ...referralCheckoutFields(),
      });
    },
    onError: (error: Error & { checkoutCode?: string }) => {
      const code = error.checkoutCode;
      ticketEvent(repertoireId, (code === 'not_found' || error.message.startsWith('Места недоступны:')) ? 'seats_unavailable'
        : code === 'payment_not_configured' ? 'payment_init_error'
        : error instanceof TypeError ? 'network_error' : 'checkout_error');
    },
    onSuccess: (data) => {
      if (!data.paymentUrl) {
        ticketEvent(repertoireId, 'payment_init_error');
        return;
      }
      ticketEvent(repertoireId, 'payment_redirect', true);
      // Не purchase: до банка ещё нет оплаты. Реальная цель — OrderDetailPage при paymentStatus=paid.
      const ref = referralCheckoutFields();
      reachMetrikaGoal('payment_redirect', {
        repertoire_id: repertoireId || undefined,
        offer_id: offerId || undefined,
        seats_count: seats.length,
        total_rub: displayFinalRub,
        order_number: data.orderNumber || undefined,
        referral_agent: ref.refCode || undefined,
        channel: ref.refCode ? 'referral' : undefined,
      });
      if (data.paymentUrl) {
        window.location.href = data.paymentUrl;
      }
    },
  });

  const canSubmit =
    fullName.trim().length > 2 &&
    phone.replace(/\D/g, '').length >= 10 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    seats.length > 0 &&
    (!requiresFanIdEffective || isValidFanId(fanId)) &&
    !holdExpired &&
    isTicketHoldActive(hold) &&
    (!isGift ||
      (giftRecipientEmail.trim().length > 0 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(giftRecipientEmail.trim())));

  const handleClose = useCallback(() => {
    if (checkoutMut.isPending) return;
    ticketEvent(repertoireId, holdExpired ? 'hold_expired' : canSubmit ? 'checkout_closed' : 'form_incomplete');
    onClose();
  }, [checkoutMut.isPending, onClose, repertoireId, holdExpired, canSubmit]);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth={false}
      fullWidth
      scroll="paper"
      PaperProps={{
        className: styles.paper,
        elevation: 0,
        'aria-labelledby': 'ticket-purchase-title',
      }}
      BackdropProps={{ className: styles.overlay }}
    >
      <span className={styles.accentBar} aria-hidden />
      <div className={styles.head}>
        <p className={styles.kicker}>Оформление</p>
        <h2 id="ticket-purchase-title" className={styles.title}>
          Данные для оплаты
        </h2>
        <IconButton className={styles.closeBtn} aria-label="Закрыть" onClick={handleClose} size="small">
          <CloseIcon fontSize="small" />
        </IconButton>
      </div>

      <DialogContent className={styles.body}>
        <ol className={styles.steps} aria-label="Шаги оформления">
          <li className={styles.stepDone}>Места</li>
          <li className={styles.stepCurrent}>Данные</li>
          <li>Оплата</li>
        </ol>
        <p className={styles.stepsHint}>
          {prepaid ? PREORDER_TERMS : 'После подтверждения — редирект в банк. Электронный билет придёт на email.'}
        </p>

        <TicketHoldTimer
          prepaidNutcracker={prepaid}
          hold={holdExpired ? null : hold}
          variant="dialog"
          onExpired={() => {
            ticketEvent(repertoireId, 'hold_expired');
            setHoldExpired(true);
            onHoldExpired?.();
          }}
        />

        <div className={styles.eventBlock}>
          <p className={styles.eventTitle}>{eventTitle}</p>
          <div className={styles.sessionBlock}>
            <span className={styles.sessionLabel}>Сеанс</span>
            <p className={styles.sessionWhen}>
              {sessionLabel?.trim() || 'Дата и время уточняются'}
            </p>
          </div>
          {descriptionLead?.trim() ? (
            <p className={styles.eventDesc}>{descriptionLead.trim()}</p>
          ) : null}
          {requiresPassportManager ? (
            <div className={styles.fanIdBlock} role="note" style={{ marginTop: 12 }}>
              <p className={styles.fanIdBlockTitle}>Паспортные данные</p>
              <p className={styles.fanIdBlockHint}>{prepaid ? 'Для именных билетов потребуются паспортные данные.' : PASSPORT_MANAGER_NOTICE}</p>
            </div>
          ) : null}
          <div className={styles.seatsRow}>
            <span className={styles.seatsLabel}>{prepaid ? 'Количество билетов в предзаказе' : 'Места'}</span>
            {prepaid ? seats.length : (seatLabels?.length ? seatLabels : seats).map((s, idx) => (
              <span key={`${s}-${idx}`} className={styles.seatChip}>
                {s}
              </span>
            ))}
          </div>
        </div>

        <FormControlLabel
          control={<Checkbox checked={isGift} onChange={(_, c) => setIsGift(c)} />}
          label="Оформить как подарок"
          sx={{ mt: 2, mb: isGift ? 1 : 0, ml: 0 }}
        />
        {isGift ? (
          <div className={styles.giftBlock}>
            {requiresFanIdEffective ? (
              <p className={styles.giftHint}>
                FAN ID указывает покупатель — получателю понадобится тот же ID на входе.
              </p>
            ) : null}
            <TextField
              required
              label="Email получателя"
              type="email"
              value={giftRecipientEmail}
              onChange={(e) => setGiftRecipientEmail(e.target.value)}
              fullWidth
              size="medium"
              className={styles.field}
              sx={fieldSx}
            />
            <TextField
              label="Имя получателя"
              value={giftRecipientName}
              onChange={(e) => setGiftRecipientName(e.target.value)}
              fullWidth
              size="medium"
              className={styles.field}
              sx={fieldSx}
            />
            <TextField
              label="Поздравление"
              value={giftMessage}
              onChange={(e) => setGiftMessage(e.target.value)}
              fullWidth
              size="medium"
              multiline
              minRows={2}
              placeholder="Необязательно"
              className={styles.field}
              sx={fieldSx}
            />
          </div>
        ) : null}

        {requiresFanIdEffective ? (
          <div className={styles.fanIdBlock} role="note">
            <p className={styles.fanIdBlockTitle}>FAN ID обязателен</p>
            <p className={styles.fanIdBlockHint}>{FAN_ID_NOTICE}</p>
          </div>
        ) : null}

        <p className={styles.sectionLabel}>Контакты</p>
        <div className={styles.formGrid}>
          {requiresFanIdEffective ? (
            <TextField
              required
              label="Номер FAN ID"
              value={fanId}
              onChange={(e) => setFanId(e.target.value.toUpperCase())}
              fullWidth
              size="medium"
              placeholder="Карта болельщика"
              helperText="8–20 символов, латиница и цифры"
              className={styles.field}
              sx={fieldSx}
            />
          ) : null}
          <TextField
            required
            label="ФИО"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            fullWidth
            size="medium"
            autoComplete="name"
            className={styles.field}
            sx={fieldSx}
          />
          <div className={styles.formRow2}>
            <TextField
              required
              label="Телефон"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              fullWidth
              size="medium"
              autoComplete="tel"
              placeholder="+7"
              className={styles.field}
              sx={fieldSx}
            />
            <TextField
              required
              label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              fullWidth
              size="medium"
              autoComplete="email"
              type="email"
              className={styles.field}
              sx={fieldSx}
            />
          </div>
          <div className={styles.promoWrap}>
            <TextField
              label="Промокод"
              value={promo}
              onChange={(e) => setPromo(e.target.value.toUpperCase())}
              fullWidth
              size="medium"
              placeholder="Если есть"
              className={styles.field}
              sx={fieldSx}
            />
            {promoHint ? (
              <p
                className={`${styles.promoHint} ${promoHint.ok ? styles.promoHintOk : styles.promoHintBad}`}
                role="status"
              >
                {promoHint.text}
              </p>
            ) : null}
          </div>
        </div>

        <div className={styles.summary}>
          <p className={styles.summaryKicker}>Сводка</p>
          <div className={styles.row}>
            <span className={styles.rowMuted}>Билеты, {seats.length} шт.</span>
            <span className={styles.rowPrice}>{base.toLocaleString('ru-RU')} ₽</span>
          </div>
          {promoDiscountRub != null && promoDiscountRub > 0 ? (
            <div className={`${styles.row} ${styles.discountRow}`}>
              <span>Скидка по промокоду</span>
              <span className={styles.rowPrice}>−{promoDiscountRub.toLocaleString('ru-RU')} ₽</span>
            </div>
          ) : null}
          <hr className={styles.divider} />
          <div className={styles.totalRow}>
            <span className={styles.totalLabel}>К оплате</span>
            <span className={styles.totalValue}>{displayFinalRub.toLocaleString('ru-RU')} ₽</span>
          </div>
        </div>

        {checkoutMut.isError ? (
          <div className={styles.errorBox} role="alert">
            {(checkoutMut.error as Error)?.message || 'Не удалось перейти к оплате'}
          </div>
        ) : null}

        <p className={styles.legal}>
          Далее откроется защищённая страница <strong>Т-Банка</strong>. {prepaid ? 'Предоплата не подтверждает выкуп билетов и не закрепляет места.' : 'До оплаты бронь только у нас и на почте; у оператора места закрепятся после оплаты. После успешной оплаты мы пришлём письмо с подтверждением заказа и, при первой покупке, ссылку для входа в личный кабинет.'}
        </p>
      </DialogContent>

      <Box className={styles.footer} component="div">
        <Button className={styles.btnGhost} onClick={handleClose} disabled={checkoutMut.isPending} color="inherit">
          Отмена
        </Button>
        <Button
          className={styles.btnPrimary}
          variant="contained"
          disableElevation
          disabled={!canSubmit || checkoutMut.isPending}
          onClick={() => {
            ticketEvent(repertoireId, 'checkout_start', true);
            reachMetrikaGoal('checkout_start', {
              repertoire_id: repertoireId || undefined,
              offer_id: offerId || undefined,
              seats_count: seats.length,
              total_rub: displayFinalRub,
            });
            checkoutMut.mutate();
          }}
        >
          {checkoutMut.isPending ? (
            <CircularProgress size={22} sx={{ color: '#fff' }} />
          ) : (
            'Перейти к оплате'
          )}
        </Button>
      </Box>
    </Dialog>
  );
}
