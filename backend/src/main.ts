import { BadRequestException, ValidationPipe, ValidationError } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { allowedOrigins } from './common/origins';
import { humaniseError } from './common/field-labels';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().disable('x-powered-by'); // don't advertise the framework
  app.use(securityHeaders);
  // FRONTEND_URL can list several addresses, comma-separated, e.g. localhost and this PC's network IP
  app.enableCors({ origin: allowedOrigins(), credentials: true });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    // Errors use the names people see on screen ("2IC phone must be a 10-digit Indian mobile number")
    exceptionFactory: (errors: ValidationError[]) => new BadRequestException(flatten(errors).map(humaniseError)),
  }));
  app.setGlobalPrefix('api');
  await app.listen(process.env.PORT ?? 4010);
}
bootstrap();

/**
 * Security headers on every API response (audit A7). The API only returns JSON and files,
 * so its policy is strict. HSTS is sent only when HTTPS is on (COOKIE_SECURE=true).
 */
function securityHeaders(req: { path: string }, res: { setHeader: (k: string, v: string) => void }, next: () => void) {
  // Documents open inside the app's preview window (or a new tab): a strict CSP there stops the
  // browser's own PDF and picture viewer from showing them
  const isFile = req.path.startsWith('/api/files') || /^\/api\/employee-documents\/[^/]+\/file$/.test(req.path);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', isFile ? 'cross-origin' : 'same-site');
  res.setHeader(
    'Content-Security-Policy',
    isFile
      ? `frame-ancestors ${allowedOrigins().join(' ')}` // only the app may show a document in its preview; the browser's PDF viewer needs the rest open
      : "default-src 'none'; frame-ancestors 'none'",
  );
  if (!isFile) res.setHeader('X-Frame-Options', 'DENY');
  if (process.env.COOKIE_SECURE === 'true') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

function flatten(errors: ValidationError[], prefix = ''): string[] {
  return errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}).map((m) => (prefix ? `${prefix}${m}` : m)),
    ...flatten(e.children ?? [], ''),
  ]);
}
