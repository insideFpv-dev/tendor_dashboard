import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { allowedOrigins } from './common/origins';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // FRONTEND_URL can list several addresses, comma-separated, e.g. localhost and this PC's network IP
  app.enableCors({ origin: allowedOrigins(), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api');
  await app.listen(process.env.PORT ?? 4010);
}
bootstrap();
