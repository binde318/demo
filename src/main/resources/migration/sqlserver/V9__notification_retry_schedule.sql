-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- Failed emails wait until next_attempt_at before retrying; created_at orders the queue
-- and drives clean-up of old records. Existing rows take the time of the upgrade.
IF OBJECT_ID(N'memo_notification_delivery', N'U') IS NOT NULL AND COL_LENGTH(N'memo_notification_delivery', N'next_attempt_at') IS NULL
  EXEC(N'ALTER TABLE memo_notification_delivery ADD next_attempt_at datetimeoffset(6)');
IF OBJECT_ID(N'memo_notification_delivery', N'U') IS NOT NULL AND COL_LENGTH(N'memo_notification_delivery', N'created_at') IS NULL
  EXEC(N'ALTER TABLE memo_notification_delivery ADD created_at datetimeoffset(6) NOT NULL DEFAULT SYSDATETIMEOFFSET()');
