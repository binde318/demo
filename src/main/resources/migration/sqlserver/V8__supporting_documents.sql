-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- Supporting documents share memo_document_version but are numbered separately
-- from memo PDF versions.
IF OBJECT_ID(N'memo_document_version', N'U') IS NOT NULL AND COL_LENGTH(N'memo_document_version', N'supporting_document') IS NULL
  EXEC(N'ALTER TABLE memo_document_version ADD supporting_document bit NOT NULL DEFAULT 0');
