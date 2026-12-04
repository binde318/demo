-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- A database sequence allocates memo numbers atomically across API instances.
IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = N'memo_reference_seq')
  EXEC(N'CREATE SEQUENCE memo_reference_seq AS bigint START WITH 1 INCREMENT BY 1');
