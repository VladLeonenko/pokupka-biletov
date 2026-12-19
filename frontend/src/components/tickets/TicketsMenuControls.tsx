import type { ReactNode } from 'react';
import { Menu, MenuItem, Popover } from '@mui/material';

const controls = { Menu, MenuItem, Popover };

// Keep MUI's menu items as direct children so keyboard navigation works.
export default function TicketsMenuControls({ children }: {
  children: (components: typeof controls) => ReactNode;
}) {
  return <>{children(controls)}</>;
}
