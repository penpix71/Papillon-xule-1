export const config = {
  port: Number(process.env.PORT ?? 3000),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USER ?? 'xule',
    password: process.env.DB_PASSWORD ?? 'xule',
    database: process.env.DB_NAME ?? 'xule_dev',
    // Dev and test use schema sync. Production must switch this off and run migrations.
    synchronize: (process.env.DB_SYNC ?? 'true') === 'true',
  },
  // Where people sign in to the app. It is written into the handover message sent to a new school.
  appUrl: process.env.APP_URL ?? 'http://localhost:3001',
  // The application admin (you). The account is created or updated from these on every start,
  // so changing PLATFORM_ADMIN_PASSWORD and redeploying changes the password.
  platformAdmin: {
    email: process.env.PLATFORM_ADMIN_EMAIL ?? '',
    password: process.env.PLATFORM_ADMIN_PASSWORD ?? '',
  },
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-secret-change-me',
  jwtTtl: process.env.JWT_TTL ?? '8h',
  uploadDir: process.env.UPLOAD_DIR ?? './storage',
  // Comma-separated list, e.g. https://<user>.github.io,http://localhost:3001
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:3001')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  sms: {
    provider: process.env.SMS_PROVIDER ?? 'console', // 'console' or 'http'
    apiUrl: process.env.SMS_API_URL ?? '',
    apiKey: process.env.SMS_API_KEY ?? '',
    senderId: process.env.SMS_SENDER_ID ?? 'XULE',
  },
  email: {
    provider: process.env.EMAIL_PROVIDER ?? 'console', // 'console' or 'http'
    apiUrl: process.env.EMAIL_API_URL ?? '',
    apiKey: process.env.EMAIL_API_KEY ?? '',
    from: process.env.EMAIL_FROM ?? 'Papillon Xule <no-reply@papillon.example>',
  },
  callbackSecret: process.env.CALLBACK_SECRET ?? 'dev-callback-secret',
  expenseHeadThreshold: Number(process.env.EXPENSE_HEAD_THRESHOLD ?? 500000),
  outboxEnabled: (process.env.OUTBOX_ENABLED ?? 'true') === 'true',
  exposeResetToken: (process.env.EXPOSE_RESET_TOKEN ?? 'true') === 'true',
};
