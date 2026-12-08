import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  Controller, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException,
  Query, Res, ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type { Response } from 'express';
import { createReadStream, existsSync } from 'fs';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { ExtractionService } from './extraction.service';

const LOCAL_PREFIX = 'local:';
const LINK_SECONDS = 300;

/**
 * Stores documents in S3 / Cloudflare R2 when S3_BUCKET and both S3 keys are set in .env;
 * otherwise on this server's disk (UPLOAD_DIR, default ./uploads) — handy for development.
 * The returned key is saved in TenderDocument.fileUrl ("local:…" for files on disk).
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger('Storage');
  private readonly useS3 = !!(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);
  private readonly dir = resolve(process.env.UPLOAD_DIR || 'uploads');
  private s3 = new S3Client({
    region: process.env.S3_REGION,
    endpoint: process.env.S3_ENDPOINT || undefined,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    },
  });

  constructor() {
    this.logger.log(this.useS3 ? `Saving documents to S3 bucket "${process.env.S3_BUCKET}"` : `S3 not configured: saving documents on disk in ${this.dir}`);
  }

  async upload(file: Express.Multer.File, folder: string): Promise<string> {
    const safeName = file.originalname.replace(/[^\w.\-() ]+/g, '_');
    const key = `${folder}/${randomUUID()}-${safeName}`;
    try {
      if (!this.useS3) {
        const path = this.localPath(key);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, file.buffer);
        return LOCAL_PREFIX + key;
      }
      await this.s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: file.buffer, ContentType: file.mimetype }));
      return key;
    } catch (e) {
      this.logger.error(`Could not save ${file.originalname}: ${(e as Error).message}`);
      throw new ServiceUnavailableException(`Could not save the file (${(e as Error).message}). Check the file storage settings in backend/.env.`);
    }
  }

  /** Saves raw bytes (e.g. an encrypted employee ID) under a folder; returns the key. */
  uploadBytes(bytes: Buffer, folder: string, name = 'file.bin'): Promise<string> {
    return this.upload({ buffer: bytes, originalname: name, mimetype: 'application/octet-stream', size: bytes.length } as Express.Multer.File, folder);
  }

  /** Reads a stored file back (used for encrypted employee IDs, which are never served by link). */
  async read(key: string): Promise<Buffer> {
    if (key.startsWith(LOCAL_PREFIX)) return readFile(this.localPath(key.slice(LOCAL_PREFIX.length)));
    const out = await this.s3.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
    return Buffer.from(await out.Body!.transformToByteArray());
  }

  async remove(key: string): Promise<void> {
    if (key.startsWith(LOCAL_PREFIX)) {
      await unlink(this.localPath(key.slice(LOCAL_PREFIX.length))).catch(() => {});
      return;
    }
    await this.s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
  }

  /** A short-lived link (5 minutes) to open a stored document. */
  /** 5-minute link. download=false opens in the browser (preview), true saves the file. */
  async signedUrl(key: string, fileName: string, download = false): Promise<string> {
    const disposition = `${download ? 'attachment' : 'inline'}; filename="${fileName.replace(/"/g, '')}"`;
    if (key.startsWith(LOCAL_PREFIX)) {
      const k = key.slice(LOCAL_PREFIX.length);
      const exp = Math.floor(Date.now() / 1000) + LINK_SECONDS;
      const base = process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT ?? 4010}`;
      // The download flag is part of the signature, so a preview link can't be turned into a download
      const q = new URLSearchParams({ k, n: fileName, e: String(exp), s: this.sign(k, fileName, exp, download) });
      if (download) q.set('d', '1');
      return `${base}/api/files?${q.toString()}`;
    }
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        ResponseContentDisposition: disposition,
      }),
      { expiresIn: LINK_SECONDS },
    );
  }

  /** Checks a local link and returns the file path to send. */
  verifyLocalLink(k: string, n: string, e: string, s: string, download = false): string {
    const exp = Number(e);
    if (!k || !s || !Number.isFinite(exp) || exp < Date.now() / 1000) throw new ForbiddenException('This link has expired. Open the document again.');
    const expected = Buffer.from(this.sign(k, n, exp, download));
    const given = Buffer.from(s);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new ForbiddenException('Invalid link');
    const path = this.localPath(k);
    if (!existsSync(path)) throw new NotFoundException('File not found');
    return path;
  }

  private sign(k: string, n: string, exp: number, download: boolean) {
    return createHmac('sha256', process.env.JWT_SECRET ?? 'dev').update(`${k}|${n}|${exp}${download ? '|d' : ''}`).digest('hex');
  }

  /** Path inside the upload folder (never outside it). */
  private localPath(key: string) {
    const p = resolve(this.dir, key);
    if (!p.startsWith(this.dir + sep)) throw new ForbiddenException('Invalid file path');
    return p;
  }
}

/** Serves files stored on disk through the signed 5-minute links above (no login needed: the link is the permission). */
@Controller('files')
export class FilesController {
  constructor(private storage: StorageService) {}

  @Get()
  file(
    @Query('k') k: string, @Query('n') n: string, @Query('e') e: string, @Query('s') s: string,
    @Query('d') d: string | undefined, @Res() res: Response,
  ) {
    const path = this.storage.verifyLocalLink(k, n ?? '', e, s, d === '1');
    const name = (n || 'document').replace(/["\r\n]/g, '');
    const ext = name.toLowerCase().split('.').pop() ?? '';
    const type = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }[ext] ?? 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `${d === '1' ? 'attachment' : 'inline'}; filename="${name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    createReadStream(path).pipe(res);
  }
}

@Module({
  controllers: [FilesController],
  providers: [StorageService, ExtractionService],
  exports: [StorageService, ExtractionService],
})
export class DocumentsModule {}

