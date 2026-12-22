import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { useLocation } from 'react-router-dom';

type Ask = (message: string, action: string, destructive?: boolean) => Promise<boolean>;
type Request = { message: string; action: string; destructive: boolean };
const ConfirmContext = createContext<Ask | null>(null);

export function useAdminConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('Admin confirmation provider missing');
  return ask;
}

export function ConfirmProvider({ children }: PropsWithChildren) {
  const { key } = useLocation();
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<((value: boolean) => void) | null>(null);
  const finish = useCallback((answer: boolean) => {
    pending.current?.(answer);
    pending.current = null;
    setRequest(null);
  }, []);

  // A decision applies only to the route and action that opened the dialog.
  useLayoutEffect(() => {
    setRequest(null);
    return () => {
      pending.current?.(false);
      pending.current = null;
    };
  }, [key]);

  const ask = useCallback<Ask>((message, action, destructive = true) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      pending.current = resolve;
      setRequest({ message, action, destructive });
    });
  }, []);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Dialog open={!!request} onClose={() => finish(false)} maxWidth="xs" fullWidth
        aria-labelledby="bv-confirm-title" aria-describedby="bv-confirm-message">
        <DialogTitle id="bv-confirm-title">Подтверждение действия</DialogTitle>
        <DialogContent>
          <DialogContentText id="bv-confirm-message" color="text.primary">{request?.message}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => finish(false)}>Отмена</Button>
          <Button variant="contained" color={request?.destructive ? 'error' : 'primary'}
            onClick={() => finish(true)}>{request?.action}</Button>
        </DialogActions>
      </Dialog>
    </ConfirmContext.Provider>
  );
}
