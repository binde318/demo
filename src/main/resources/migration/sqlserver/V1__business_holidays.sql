-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
-- Superseded by V3 (calendar-day SLAs), which drops this table again.
IF COL_LENGTH(N'memo_sla_policy', N'default_sla_days') IS NULL AND OBJECT_ID(N'memo_business_holiday', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_business_holiday (id uniqueidentifier NOT NULL, holiday_date date NOT NULL, name varchar(200) NOT NULL, CONSTRAINT pk_memo_business_holiday PRIMARY KEY (id), CONSTRAINT uk_memo_business_holiday_date UNIQUE (holiday_date))');
