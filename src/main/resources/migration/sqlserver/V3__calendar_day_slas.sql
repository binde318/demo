-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
IF COL_LENGTH(N'memo_sla_policy', N'default_business_days') IS NOT NULL AND COL_LENGTH(N'memo_sla_policy', N'default_sla_days') IS NULL
  EXEC sp_rename N'memo_sla_policy.default_business_days', N'default_sla_days', N'COLUMN';
IF COL_LENGTH(N'memo_committee', N'default_sla_business_days') IS NOT NULL AND COL_LENGTH(N'memo_committee', N'default_sla_days') IS NULL
  EXEC sp_rename N'memo_committee.default_sla_business_days', N'default_sla_days', N'COLUMN';
IF COL_LENGTH(N'memo', N'sla_business_days') IS NOT NULL AND COL_LENGTH(N'memo', N'sla_days') IS NULL
  EXEC sp_rename N'memo.sla_business_days', N'sla_days', N'COLUMN';
IF COL_LENGTH(N'memo_route_step', N'sla_business_days') IS NOT NULL AND COL_LENGTH(N'memo_route_step', N'sla_days') IS NULL
  EXEC sp_rename N'memo_route_step.sla_business_days', N'sla_days', N'COLUMN';
IF OBJECT_ID(N'memo_business_holiday', N'U') IS NOT NULL
  EXEC(N'DROP TABLE memo_business_holiday');
