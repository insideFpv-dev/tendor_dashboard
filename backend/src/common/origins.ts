/**
 * Browser addresses allowed to call the API, from FRONTEND_URL (comma-separated), e.g.
 *   FRONTEND_URL="http://localhost:3010,http://192.168.1.25:3010"
 */
export function allowedOrigins(): string[] {
  return (process.env.FRONTEND_URL ?? 'http://localhost:3010')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}
