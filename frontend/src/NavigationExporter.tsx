import { useNavigate } from 'react-router-dom';
import { useEffect } from 'react';

export function NavigationExporter() {
  const navigate = useNavigate();
  useEffect(() => {
    (window as unknown as { __navigate?: (path: string) => void }).__navigate = (path: string) =>
      navigate(path);
    return () => {
      delete (window as unknown as { __navigate?: (path: string) => void }).__navigate;
    };
  }, [navigate]);
  return null;
}
