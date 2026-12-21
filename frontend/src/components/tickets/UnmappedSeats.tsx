import { bdtOverview } from '@/utils/performanceHall';
import type { HallSelectedSeat } from './TicketHallInteractiveBlock';
import styles from './UnmappedSeats.module.css';

type Props = {
  listOnly?: boolean;
  mappedKeys?: Set<string>;
  circusBoxes?: boolean;
  circus?: boolean;
  mdm?: boolean;
  seats: HallSelectedSeat[];
  selected: HallSelectedSeat[];
  busy: boolean;
  onToggle: (group: HallSelectedSeat[]) => void;
  expanded: boolean;
};

export function UnmappedSeats({ listOnly, mappedKeys, circusBoxes, circus, mdm, seats, selected, busy, onToggle, expanded }: Props) {
  const rows = new Map<string, HallSelectedSeat[]>();
  for (const seat of seats) {
    const group = JSON.stringify([seat.offerId, seat.sector, seat.row, seat.priceKey]);
    const row = rows.get(group) ?? [];
    row.push(seat);
    rows.set(group, row);
  }
  const groups = [...rows];
  if (listOnly) groups.sort(([,a],[,b])=>a[0].row.localeCompare(b[0].row,'ru',{numeric:true}) ||
    a[0].seat.localeCompare(b[0].seat,'ru',{numeric:true}));
  const chosen = new Set(selected.map(s => s.key));
  return (
    <details className={styles.list} open={expanded} data-unmapped-seats>
      <summary>{listOnly ? 'Выберите места' : mdm ? 'Выбор мест по рядам' : circusBoxes ? 'Места в ложах' : 'Места без отметки на схеме'} · {seats.length}</summary>
      {circusBoxes && <p className={styles.note}>В ложах нумерация рядов отличается от схемы. Ниже указаны ряды и места по данным поставщика.</p>}
      {circus && !circusBoxes && <p className={styles.note}>Сектор или ряд не совпадает с планом манежа. Места указаны по данным поставщика.</p>}
      {mdm && <p className={styles.note}>Нумерация в билетах отличается от плана МДМ. Места без отметки можно выбрать здесь.</p>}
      {listOnly && <p className={styles.note}>На «Что делать» партер перестроен в амфитеатр. Номера указаны по билетам.</p>}
      <div className={styles.rows} data-full={!!listOnly}>
        {groups.map(([key, group]) => {
          if (circus || mdm || listOnly) group.sort((a,b)=>a.seat.localeCompare(b.seat,'ru',{numeric:true}));
          const batch = (listOnly || mdm || circus) && group.length >= 2 && group.length <= 4 &&
            group.every((s,i)=>/^\d+$/.test(s.seat) && Number(s.seat)===Number(group[0].seat)+i);
          const allSelected = group.every(s=>chosen.has(s.key));
          const { sector, row, priceKey } = group[0];
          const price = Number(priceKey).toLocaleString('ru-RU') + ' ₽';
          const label = circus ? sector.toUpperCase().replace(/^ЛОЖА /, 'Ложа ').replace(/^СЕКТОР /, 'Сектор ') : sector.charAt(0).toUpperCase()+sector.slice(1);
          const title = row && row !== '0' && row !== '-' ? label + ' · ряд ' + row : label;
          return (
            <div className={styles.row} key={key}>
              <strong>{title}</strong>
              <span>{price} за билет</span>
              {mappedKeys && <span>Без отметки на схеме — {group.filter(s => !mappedKeys.has(s.key)).map(s => s.seat).join(', ')}</span>}
              <div className={styles.numbers} data-compact={!!mdm || !!circus || !!listOnly}>
                {group.map(s => (
                  <button type="button" key={s.key} aria-pressed={chosen.has(s.key)}
                    aria-label={title + ', место ' + s.seat + ', ' + price}
                    disabled={busy} onClick={() => onToggle([s])}>
                    {chosen.has(s.key) ? '✓ ' : ''}{mdm || circus || listOnly ? '' : 'Место '}{s.seat}
                  </button>
                ))}
              </div>
              {batch && <button type="button" className={styles.batch} disabled={busy}
                aria-pressed={allSelected} onClick={()=>onToggle(group)}>
                {allSelected ? 'Снять выбор' : 'Выбрать места'} {group[0].seat}–{group[group.length-1].seat}
                {' · '}{(Number(priceKey)*group.length).toLocaleString('ru-RU')} ₽
              </button>}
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
      <p className={styles.note}>Общий план без нумерации. Выберите ряд и место в списке выше.</p>
      <svg viewBox="0 100 1550 1550" role="img" aria-label="Общий план зала без нумерации" className={styles.overview}>
        {bdtOverview().map(([x,y]) => <circle key={x+'-'+y} cx={x} cy={y} r={16} fill="#888" />)}
      </svg>
    </details>
  );
}
