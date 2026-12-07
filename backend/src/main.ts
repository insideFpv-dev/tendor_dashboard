import { BadRequestException, ValidationPipe, ValidationError } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { allowedOrigins } from './common/origins';
import { humaniseError } from './common/field-labels';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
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

function flatten(errors: ValidationError[], prefix = ''): string[] {
  return errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}).map((m) => (prefix ? `${prefix}${m}` : m)),
    ...flatten(e.children ?? [], ''),
  ]);
}
