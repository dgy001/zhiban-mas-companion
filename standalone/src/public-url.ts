/// <reference types="vite/client" />

const base = `/${(import.meta.env.VITE_APP_BASE_PATH || '').replace(/^\/+|\/+$/g, '')}/`.replace(/\/+/g, '/');

// API responses retain origin-relative URLs so both local and hosted pages work.
export function appUrl(url: string): string {
  if (!url.startsWith('/') || url.startsWith('//') || base === '/' || url.startsWith(base)) return url;
  return `${base}${url.slice(1)}`;
}
