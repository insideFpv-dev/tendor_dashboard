'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export interface IntegrationInfo {
  canvaAcceptanceTemplateUrl: string | null;
  calendar: { on: boolean; group: string; sender: string; pending: number; lastError: string | null };
  erp: { configured: boolean; enabled: boolean; url: string | null };
  transit: { key: string; place: string; days: number }[];
}

/** Integration switches and the transit table (read-only, for every signed-in user). */
export function useIntegrations() {
  const [info, setInfo] = useState<IntegrationInfo | null>(null);
  useEffect(() => {
    api<IntegrationInfo>('/integrations').then(setInfo).catch(() => {});
  }, []);
  return info;
}

export const placeKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const transitFor = (info: IntegrationInfo | null, city: string, state: string) => {
  const m = new Map((info?.transit ?? []).map((t) => [t.key, t.days]));
  return m.get(placeKey(city)) ?? m.get(placeKey(state)) ?? null;
};
