// Runs before any test module loads. Forces the test database, so the e2e suite never touches dev data.
process.env.DB_NAME = 'xule_test';
process.env.DB_SYNC = 'true';
process.env.OUTBOX_ENABLED = 'false';
process.env.EXPOSE_RESET_TOKEN = 'true';
