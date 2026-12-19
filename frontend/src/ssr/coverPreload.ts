import { createContext } from 'react';

// Request-local collector. The image component owns the responsive candidates and sizes.
export type Cover = { src: string; srcSet?: string; sizes?: string };
export const CoverPreload = createContext<((cover: Cover) => void) | null>(null);
