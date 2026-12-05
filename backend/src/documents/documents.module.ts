import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Module } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ExtractionService } from './extraction.service';

/** Stores PDFs in S3 or Cloudflare R2. Returns the object key saved in TenderDocument.fileUrl. */
@Injectable()
export class StorageService {
  private s3 = new S3Client({
    region: process.env.S3_REGION,
    endpoint: process.env.S3_ENDPOINT || undefined,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    },
  });

  async upload(file: Express.Multer.File, folder: string): Promise<string> {
    const key = `${folder}/${randomUUID()}-${file.originalname}`;
    await this.s3.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      }),
    );
    return key;
  }

  // TODO: getSignedUrl(key) for viewing PDFs in the browser (@aws-sdk/s3-request-presigner)
}

@Module({
  providers: [StorageService, ExtractionService],
  exports: [StorageService, ExtractionService],
})
export class DocumentsModule {}
