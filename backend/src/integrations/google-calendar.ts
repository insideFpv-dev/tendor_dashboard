import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Google Calendar through a Workspace service account with domain-wide delegation
 * (rebuild brief, Part F 1). Events are created in the sending account's calendar
 * (bids@insidefpv.com) and invite the group (trials@insidefpv.com) plus named attendees.
 *
 * Credentials come from the environment only, never the database:
 *   GOOGLE_SERVICE_ACCOUNT_FILE=/path/to/service-account.json
 * or
 *   GOOGLE_SERVICE_ACCOUNT_EMAIL=...@....iam.gserviceaccount.com
 *   GOOGLE_SERVICE_ACCOUNT_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
 *
 * In Google Admin → Security → API controls → Domain-wide delegation, allow the service
 * account's client ID the scope https://www.googleapis.com/auth/calendar.events
 * No Google library is needed: the token is a signed JWT (RS256) exchanged over HTTPS.
 */

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export interface CalendarInvite {
  summary: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
  attendees: string[]; // emails
}

interface Credentials { email: string; key: string }

export function googleCredentials(env = process.env): Credentials | null {
  try {
    if (env.GOOGLE_SERVICE_ACCOUNT_FILE) {
      const json = JSON.parse(readFileSync(env.GOOGLE_SERVICE_ACCOUNT_FILE, 'utf8')) as { client_email: string; private_key: string };
      return { email: json.client_email, key: json.private_key };
    }
  } catch {
    return null;
  }
  if (env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_SERVICE_ACCOUNT_KEY) {
    return { email: env.GOOGLE_SERVICE_ACCOUNT_EMAIL, key: env.GOOGLE_SERVICE_ACCOUNT_KEY.replace(/\\n/g, '\n') };
  }
  return null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** The signed assertion Google exchanges for an access token (acting as `sender`). */
export function signedAssertion(creds: Credentials, sender: string, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: creds.email, sub: sender, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(creds.key);
  return `${header}.${claims}.${b64url(signature)}`;
}

/** Event body for the Calendar API, in Asia/Kolkata. */
export function eventBody(e: CalendarInvite) {
  return {
    summary: e.summary,
    description: e.description,
    location: e.location,
    start: { dateTime: e.start.toISOString(), timeZone: 'Asia/Kolkata' },
    end: { dateTime: e.end.toISOString(), timeZone: 'Asia/Kolkata' },
    attendees: [...new Set(e.attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))].map((email) => ({ email })),
    reminders: { useDefault: true },
  };
}

export class GoogleCalendarClient {
  private cached: { token: string; until: number } | null = null;
  constructor(private creds: Credentials, private sender: string) {}

  private async token(): Promise<string> {
    if (this.cached && this.cached.until > Date.now() + 60_000) return this.cached.token;
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedAssertion(this.creds, this.sender) }),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) {
      throw new Error(`Google sign-in failed: ${body.error_description ?? body.error ?? res.status}. Check the service account and its domain-wide delegation for ${this.sender}.`);
    }
    this.cached = { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }

  private async call(method: string, url: string, body?: unknown) {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (method === 'DELETE' && (res.status === 404 || res.status === 410)) return null; // already gone
    const json = (await res.json().catch(() => ({}))) as { id?: string; summary?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(`Google Calendar: ${json.error?.message ?? res.status}`);
    return json;
  }

  /** Creates or updates the event; returns its id. Attendees get the invite or the change by email. */
  async upsert(eventId: string | null, invite: CalendarInvite): Promise<string> {
    const body = eventBody(invite);
    if (eventId) {
      try {
        const r = await this.call('PATCH', `${API}/${encodeURIComponent(eventId)}?sendUpdates=all`, body);
        return r?.id ?? eventId;
      } catch (e) {
        if (!/not found|deleted/i.test((e as Error).message)) throw e; // removed in Google: create it again
      }
    }
    const r = await this.call('POST', `${API}?sendUpdates=all`, body);
    return r!.id!;
  }

  async remove(eventId: string) {
    await this.call('DELETE', `${API}/${encodeURIComponent(eventId)}?sendUpdates=all`);
  }

  /** For "Test connection": signs in and reads the sending account's next event. */
  async test(): Promise<string> {
    await this.call('GET', `${API}?maxResults=1&timeMin=${encodeURIComponent(new Date().toISOString())}`);
    return `Connected as ${this.sender}`;
  }
}
