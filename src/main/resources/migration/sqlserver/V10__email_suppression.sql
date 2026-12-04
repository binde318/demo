-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- Addresses the mail server has rejected. New emails to them are recorded as
-- undeliverable instead of being attempted.
IF OBJECT_ID(N'memo_email_suppression', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_email_suppression (email varchar(320) NOT NULL, reason varchar(1000), created_at datetimeoffset(6) NOT NULL, CONSTRAINT pk_memo_email_suppression PRIMARY KEY (email))');
