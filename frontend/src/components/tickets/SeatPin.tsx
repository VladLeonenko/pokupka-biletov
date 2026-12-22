import type { hallSeatPins } from '../../utils/hallSeatPins';
import styles from './TicketHallInteractiveBlock.module.css';

type Props = {
  pin: ReturnType<typeof hallSeatPins>[number];
  width: number;
  height: number;
  zoom?: number;
  onClick: () => void;
};

export function SeatPin({pin, width, height, zoom = 1, onClick}: Props) {
  return (
    <button
      type="button"
      className={styles.seatPin}
      style={{
        left: `${100 * pin.left / width}%`,
        top: `${100 * pin.top / height}%`,
        transform: `translate(-50%, -50%) scale(${1 / zoom})`,
      }}
      aria-label={`Показать ${pin.label}`}
      onPointerDown={ev => ev.stopPropagation()}
      onClick={onClick}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <circle cx="10" cy="10" r="7" />
        <path d="M15 15l6 6M7 10h6M10 7v6" />
      </svg>
      {pin.label}
      <span className={styles.pinTarget} style={{
        left: `calc(50% + ${Math.max(-25, Math.min(25, pin.x - pin.left))}px)`,
        top: pin.y > pin.top ? '100%' : '0%',
        transform: pin.y > pin.top ? undefined : 'translate(-50%, -50%) rotate(225deg)',
      }} />
    </button>
  );
}
