import type { hallSeatPins } from '../../utils/hallSeatPins';
import styles from './TicketHallInteractiveBlock.module.css';

type Props = {
  pin: ReturnType<typeof hallSeatPins>[number];
  width: number;
  height: number;
  zoom?: number;
  sectorTinted?: boolean;
  onClick: () => void;
};

export function SeatPin({pin, width, height, zoom = 1, sectorTinted, onClick}: Props) {
  return (
    <button
      type="button"
      className={styles.seatPin}
      data-local-tint={sectorTinted ? undefined : true}
      style={{
        left: `${100 * pin.x / width}%`,
        top: `${100 * pin.y / height}%`,
        width: Math.max(44, pin.spanX + 30),
        height: Math.max(44, pin.spanY + 30),
        color: pin.color ?? '#2563eb',
        transform: `translate(-50%, -50%) scale(${1 / zoom})`,
      }}
      aria-label={`Показать ${pin.label}`}
      title={`Приблизить · ${pin.label}`}
      onPointerDown={ev => ev.stopPropagation()}
      onClick={onClick}
    />
  );
}
