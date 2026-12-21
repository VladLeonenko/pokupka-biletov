import { bdtOverview } from '@/utils/performanceHall';
import type { HallSelectedSeat } from './TicketHallInteractiveBlock';
import styles from './UnmappedSeats.module.css';

type Props = {
  listOnly?: boolean;
  mappedKeys?: Set<string>;
  circusBoxes?: boolean;
  seats: HallSelectedSeat[];
  selected: HallSelectedSeat[];
  busy: boolean;
  onToggle: (seat: HallSelectedSeat) => void;
  expanded: boolean;
};

export function UnmappedSeats({ listOnly, mappedKeys, circusBoxes, seats, selected, busy, onToggle, expanded }: Props) {
  const rows = new Map<string, HallSelectedSeat[]>();
  for (const seat of seats) {
    const group = JSON.stringify([seat.offerId, seat.sector, seat.row, seat.priceKey]);
    const row = rows.get(group) ?? [];
    row.push(seat);
    rows.set(group, row);
  }
  const chosen = new Set(selected.map(s => s.key));
  return (
    <details className={styles.list} open={expanded} data-unmapped-seats>
      <summary>{listOnly ? 'Выберите места' : mappedKeys ? 'Выбор мест по рядам' : circusBoxes ? 'Места в ложах' : 'Места без отметки на схеме'} · {seats.length}</summary>
      {circusBoxes && <p className={styles.note}>В ложах нумерация рядов отличается от схемы. Ниже указаны ряды и места по данным поставщика.</p>}
      <div className={styles.rows}>
        {[...rows].map(([key, group]) => {
          const { sector, row, priceKey } = group[0];
          const price = Number(priceKey).toLocaleString('ru-RU') + ' ₽';
          const label = circusBoxes ? sector.toUpperCase().replace(/^ЛОЖА /, 'Ложа ') : sector.charAt(0).toUpperCase()+sector.slice(1);
          const title = row && row !== '0' && row !== '-' ? label + ' · ряд ' + row : label;
          return (
            <div className={styles.row} key={key}>
              <strong>{title}</strong>
              <span>{price} за билет</span>
              {mappedKeys && <span>Без отметки на схеме — {group.filter(s => !mappedKeys.has(s.key)).map(s => s.seat).join(', ')}</span>}
              <div className={styles.numbers} data-compact={!!mappedKeys || !!circusBoxes}>
                {group.map(s => (
                  <button type="button" key={s.key} aria-pressed={chosen.has(s.key)}
                    aria-label={title + ', место ' + s.seat + ', ' + price}
                    disabled={busy} onClick={() => onToggle(s)}>
                    {chosen.has(s.key) ? '✓ ' : ''}{mappedKeys || circusBoxes ? '' : 'Место '}{s.seat}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}

export function BdtOverview() {
  return (
    <details className={styles.list}>
      <summary>План зала для «Что делать»</summary>
      <p className={styles.note}>Для спектакля партер перестроен в амфитеатр. На плане нет нумерации. Выберите ряд и место в списке выше.</p>
      <svg viewBox="0 100 1550 1550" role="img" aria-label="Общий план зала без нумерации" className={styles.overview}>
        {bdtOverview().map(([x,y]) => <circle key={x+'-'+y} cx={x} cy={y} r={16} fill="#888" />)}
      </svg>
    </details>
  );
}
