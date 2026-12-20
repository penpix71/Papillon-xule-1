import 'reflect-metadata';
import { mkdirSync } from 'fs';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { config } from './config';

export async function createApp() {
  mkdirSync(config.uploadDir, { recursive: true });
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigin, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: false }));
  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(config.port);
  console.log(`Papillon Xule API listening on :${config.port}`);
}

if (require.main === module) {
  bootstrap();
}
