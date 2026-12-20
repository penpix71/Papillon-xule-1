import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';

// Things TypeORM cannot express: the append-only audit trigger and partial unique indexes
// that make mobile money callbacks and message sends idempotent. Safe to run on every start.
const SQL = `
CREATE OR REPLACE FUNCTION xule_block_audit_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION xule_block_audit_change();

DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs;
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION xule_block_audit_change();

CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_method_reference
  ON payments (school_id, method, reference) WHERE reference IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_messages_reference
  ON messages (school_id, reference) WHERE reference IS NOT NULL;
`;

@Injectable()
export class DatabaseBootstrap implements OnApplicationBootstrap {
  constructor(private readonly ds: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ds.query(SQL);
  }
}
