const statuses: Record<string, string> = {
  pending: 'Ожидает обработки', processing: 'В обработке', paid: 'Оплачен',
  shipped: 'Отправлен', delivered: 'Доставлен', cancelled: 'Отменён', completed: 'Завершён',
};
const payments: Record<string, string> = {
  pending: 'Ожидается', paid: 'Оплачено', failed: 'Ошибка оплаты', refunded: 'Возврат',
  cancelled: 'Отменена', unpaid: 'Не оплачено',
};

export const orderLabel = (value: string) => statuses[value] ?? value;
export const paymentLabel = (value?: string) => value ? payments[value] ?? value : '—';
