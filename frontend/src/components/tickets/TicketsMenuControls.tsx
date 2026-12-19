import CheckIcon from '@mui/icons-material/Check';
import type { ReactNode } from 'react';
import { Menu, MenuItem, Popover } from '@mui/material';

const controls = { Menu, MenuItem, Popover, CheckIcon };

// Keep MUI's menu items as direct children so keyboard navigation works.
export default function TicketsMenuControls({ children }: {
  children: (components: typeof controls) => ReactNode;
}) {
  return <>{children(controls)}</>;
}
