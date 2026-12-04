-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
IF OBJECT_ID(N'memo_committee_member', N'U') IS NOT NULL AND COL_LENGTH(N'memo_committee_member', N'entra_object_id') IS NULL
  EXEC(N'ALTER TABLE memo_committee_member ADD entra_object_id varchar(36)');
IF OBJECT_ID(N'memo_committee_member', N'U') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_memo_committee_member_entra_id' AND object_id = OBJECT_ID(N'memo_committee_member'))
  EXEC(N'CREATE INDEX ix_memo_committee_member_entra_id ON memo_committee_member (entra_object_id)');
