import { createSign } from 'node:crypto';
import { googleCredentials } from './google-calendar';

/**
 * Reads PDFs from a Google Drive folder (application documents, step 4).
 *
 * Uses the same service account as Google Calendar (GOOGLE_SERVICE_ACCOUNT_FILE, or
 * GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_KEY). Two ways to give it access:
 *   1. Share the Drive folder with the service account's email (Viewer). Nothing else needed.
 *   2. Or set GOOGLE_DRIVE_USER (e.g. bids@insidefpv.com) and allow the service account the scope
 *      https://www.googleapis.com/auth/drive.readonly under domain-wide delegation; it then reads
 *      every folder that user can open.
 * Only read access is used: nothing in Drive is changed.
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile { id: string; name: string; size: number | null; modifiedTime: string }

/** The folder id from a Drive folder link (or a bare id). Null when it isn't one. */
export function driveFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?(?:mobile\/)?folders|embeddedfolderview\?id=|open\?id=)\/?([\w-]{10,})/)
    ?? s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1]!;
  return /^[\w-]{20,}$/.test(s) ? s : null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

export class GoogleDriveClient {
  private cached: { token: string; until: number } | null = null;
  constructor(private creds: { email: string; key: string }, private asUser: string | null) {}

  static fromEnv(env = process.env): GoogleDriveClient | null {
    const creds = googleCredentials(env);
    return creds ? new GoogleDriveClient(creds, env.GOOGLE_DRIVE_USER?.trim() || null) : null;
  }

  /** Who the folder must be shared with. */
  get account(): string { return this.asUser ?? this.creds.email; }

  private async token(): Promise<string> {
    if (this.cached && this.cached.until > Date.now() + 60_000) return this.cached.token;
    const now = Math.floor(Date.now() / 1000);
    const claims: Record<string, unknown> = { iss: this.creds.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 };
    if (this.asUser) claims.sub = this.asUser;
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(claims))}`;
    const assertion = `${unsigned}.${b64url(createSign('RSA-SHA256').update(unsigned).sign(this.creds.key))}`;
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`);
    this.cached = { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }

  private async get(url: string): Promise<Response> {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await this.token()}` } });
    if (res.status === 404 || res.status === 403) {
      throw new Error(`Can't open the folder. Share it with ${this.account} (Viewer) and try again.`);
    }
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`Google Drive: ${j.error?.message ?? res.status}`);
    }
    return res;
  }

  /** Checks the folder can be opened; returns its name. */
  async folderName(folderId: string): Promise<string> {
    const r = (await (await this.get(`${API}/${encodeURIComponent(folderId)}?fields=name,mimeType&supportsAllDrives=true`)).json()) as { name: string; mimeType: string };
    if (r.mimeType !== FOLDER_MIME) throw new Error('That link is a file, not a folder. Paste the folder link.');
    return r.name;
  }

  /** PDFs directly inside the folder (not in sub-folders), oldest first. */
  async listPdfs(folderId: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let page: string | undefined;
    do {
      const q = `'${folderId}' in parents and mimeType = 'application/pdf' and trashed = false`;
      const url = `${API}?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('nextPageToken,files(id,name,size,modifiedTime)')}`
        + `&orderBy=createdTime&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${page}` : ''}`;
      const r = (await (await this.get(url)).json()) as { nextPageToken?: string; files: { id: string; name: string; size?: string; modifiedTime: string }[] };
      out.push(...r.files.map((f) => ({ id: f.id, name: f.name, size: f.size ? Number(f.size) : null, modifiedTime: f.modifiedTime })));
      page = r.nextPageToken;
    } while (page);
    return out;
  }

  async download(fileId: string): Promise<Buffer> {
    const res = await this.get(`${API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
    return Buffer.from(await res.arrayBuffer());
  }
}
