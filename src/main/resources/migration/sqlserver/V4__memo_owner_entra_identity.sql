-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- The owner Entra object ID stays nullable: older rows keep using their normalized
-- email until an operator maps them to an Entra account.
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'owner_entra_object_id') IS NULL
  EXEC(N'ALTER TABLE memo ADD owner_entra_object_id varchar(36)');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_memo_owner_entra_object_id' AND object_id = OBJECT_ID(N'memo'))
  EXEC(N'CREATE INDEX ix_memo_owner_entra_object_id ON memo (owner_entra_object_id)');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_memo_owner_email_normalized' AND object_id = OBJECT_ID(N'memo'))
  EXEC(N'CREATE INDEX ix_memo_owner_email_normalized ON memo (owner_email)');
-- Only case and whitespace change. A binary comparison is needed because the
-- default collation treats differently-cased emails as equal.
IF OBJECT_ID(N'memo', N'U') IS NOT NULL
  EXEC(N'UPDATE memo SET owner_email = LOWER(LTRIM(RTRIM(owner_email))) WHERE owner_email IS NOT NULL AND owner_email COLLATE Latin1_General_BIN <> LOWER(LTRIM(RTRIM(owner_email))) COLLATE Latin1_General_BIN');
