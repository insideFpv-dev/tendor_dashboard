/**
 * Security headers for every page (audit A7) and no "X-Powered-By: Next.js".
 * The API runs on the same computer on port 4010 (see src/lib/api.ts), so the policy
 * allows that port on any host name; set NEXT_PUBLIC_API_URL to a full URL to use one fixed origin.
 */
const isDev = process.env.NODE_ENV !== 'production';
const apiPort = process.env.NEXT_PUBLIC_API_PORT ?? '4010';
const fixedApi = process.env.NEXT_PUBLIC_API_URL && process.env.NEXT_PUBLIC_API_URL !== 'auto'
  ? new URL(process.env.NEXT_PUBLIC_API_URL).origin
  : null;
const api = fixedApi
  ? [fixedApi, fixedApi.replace(/^http/, 'ws')]
  : [`http://*:${apiPort}`, `https://*:${apiPort}`, `ws://*:${apiPort}`, `wss://*:${apiPort}`];

const csp = [
  "default-src 'self'",
  // Next.js needs inline scripts (and eval in development)
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'", // fonts are served by this app, not Google (audit A8)
  `img-src 'self' data: blob: ${api.join(' ')}`,
  `connect-src 'self' ${api.join(' ')}${isDev ? ' ws: wss:' : ''}`,
  `frame-src ${api.join(' ')}`, // document preview
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const headers = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // Only meaningful once the site is on HTTPS; browsers ignore it over plain HTTP
  ...(process.env.HTTPS === 'true' ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers }];
  },
};
