// Runs before any test module loads. Forces the test database, so the e2e suite never touches dev data.
// Each agent or run can use its own database by setting TEST_DB_NAME, so parallel runs never share a schema.
process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'xule_test';
process.env.DB_SYNC = 'true';
process.env.OUTBOX_ENABLED = 'false';
process.env.EXPOSE_RESET_TOKEN = 'true';
// The application admin used by the platform tests.
process.env.PLATFORM_ADMIN_EMAIL = 'owner.test@papillon.example';
process.env.PLATFORM_ADMIN_PASSWORD = 'owner-test-password-1';
process.env.APP_URL = 'https://papillon.example.test/';
