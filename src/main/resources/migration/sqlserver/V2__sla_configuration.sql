-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- V3 renames these columns; skip them where the renamed column already exists.
IF OBJECT_ID(N'memo_committee', N'U') IS NOT NULL AND COL_LENGTH(N'memo_committee', N'default_sla_business_days') IS NULL AND COL_LENGTH(N'memo_committee', N'default_sla_days') IS NULL
  EXEC(N'ALTER TABLE memo_committee ADD default_sla_business_days int');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'sla_business_days') IS NULL AND COL_LENGTH(N'memo', N'sla_days') IS NULL
  EXEC(N'ALTER TABLE memo ADD sla_business_days int');
IF OBJECT_ID(N'memo_route_step', N'U') IS NOT NULL AND COL_LENGTH(N'memo_route_step', N'sla_business_days') IS NULL AND COL_LENGTH(N'memo_route_step', N'sla_days') IS NULL
  EXEC(N'ALTER TABLE memo_route_step ADD sla_business_days int');
IF OBJECT_ID(N'memo_sla_policy', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_sla_policy (id bigint NOT NULL, default_business_days int NOT NULL, CONSTRAINT pk_memo_sla_policy PRIMARY KEY (id))');
