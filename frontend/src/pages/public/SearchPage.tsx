import { Navigate, useSearchParams } from 'react-router-dom';

export function searchDestination(params: URLSearchParams) {
  const q = params.get('q')?.trim();
  return q ? `/events?q=${encodeURIComponent(q)}` : '/events';
}

export function SearchPage() {
  const [params] = useSearchParams();
  return <Navigate to={searchDestination(params)} replace />;
}
