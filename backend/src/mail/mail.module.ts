import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as nodemailer from 'nodemailer';

/** The primary logo (red mark + black wordmark) at the top of every email, on white (brief Part G). */
const LOGO = join(process.cwd(), 'assets', 'insidefpv-logo.png');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Sends email through your own mailbox's SMTP server (for now, e.g. Gmail with an
 * App Password, or your company mail). Set in backend/.env:
 *   SMTP_HOST=smtp.gmail.com  SMTP_PORT=465  SMTP_USER=you@insidefpv.com
 *   SMTP_PASS=<app password>  MAIL_FROM="insideFPV Tender Dashboard <you@insidefpv.com>"
 * Without SMTP_HOST nothing is sent: the message is written to the backend log instead,
 * so password-reset links still work while testing.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  private transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 465),
        secure: Number(process.env.SMTP_PORT ?? 465) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      })
    : null;

  get configured() {
    return !!this.transport;
  }

  /** Returns true if sent. Never throws: a mail problem must not break the action that triggered it. */
  async send(to: string, subject: string, text: string, files: { filename: string; content: Buffer; contentType?: string }[] = []): Promise<boolean> {
    if (!this.transport) {
      this.logger.warn(`SMTP not set up, so this email was not sent. To: ${to} | ${subject}${files.length ? ` (${files.length} attachment(s) not sent)` : ''}\n${text}`);
      return false;
    }
    try {
      const logo = existsSync(LOGO);
      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:560px">`
        + (logo ? `<img src="cid:logo@insidefpv.com" alt="insideFPV" width="160" height="47" style="display:block;margin:0 0 18px;border:0">` : '')
        + `<div style="white-space:pre-wrap;line-height:1.5">${esc(text)}</div>`
        + `<p style="color:#5C5C5C;font-size:12px;margin-top:24px">insideFPV Tender Dashboard</p></div>`;
      await this.transport.sendMail({
        from: process.env.MAIL_FROM ?? process.env.SMTP_USER, to, subject, text, html,
        attachments: [
          ...(logo ? [{ filename: 'insidefpv-logo.png', path: LOGO, cid: 'logo@insidefpv.com', contentType: 'image/png', contentDisposition: 'inline' as const }] : []),
          ...files,
        ],
      });
      return true;
    } catch (e) {
      this.logger.error(`Could not send "${subject}" to ${to}: ${(e as Error).message}`);
      return false;
    }
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
