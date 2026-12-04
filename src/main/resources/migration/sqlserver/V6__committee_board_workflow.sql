-- Idempotent: every change checks the catalog first, because databases created
-- before Flyway may already have some or all of it (often from Hibernate).
IF OBJECT_ID(N'memo_committee', N'U') IS NOT NULL AND COL_LENGTH(N'memo_committee', N'group_type') IS NULL
  EXEC(N'ALTER TABLE memo_committee ADD group_type varchar(20) NOT NULL DEFAULT ''COMMITTEE''');
IF OBJECT_ID(N'memo_committee_member', N'U') IS NOT NULL AND COL_LENGTH(N'memo_committee_member', N'chairman') IS NULL
  EXEC(N'ALTER TABLE memo_committee_member ADD chairman bit NOT NULL DEFAULT 0');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'hide_workflow_from_owner') IS NULL
  EXEC(N'ALTER TABLE memo ADD hide_workflow_from_owner bit NOT NULL DEFAULT 0');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'hide_raw_comments_from_owner') IS NULL
  EXEC(N'ALTER TABLE memo ADD hide_raw_comments_from_owner bit NOT NULL DEFAULT 0');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'structured_request') IS NULL
  EXEC(N'ALTER TABLE memo ADD structured_request varchar(4000)');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'source_document_mode') IS NULL
  EXEC(N'ALTER TABLE memo ADD source_document_mode varchar(20) NOT NULL DEFAULT ''GENERATED''');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'conditional_conditions') IS NULL
  EXEC(N'ALTER TABLE memo ADD conditional_conditions varchar(2000)');
IF OBJECT_ID(N'memo', N'U') IS NOT NULL AND COL_LENGTH(N'memo', N'replaces_memo_reference') IS NULL
  EXEC(N'ALTER TABLE memo ADD replaces_memo_reference varchar(32)');
IF OBJECT_ID(N'memo_review', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_review (id uniqueidentifier NOT NULL PRIMARY KEY, route_step_id uniqueidentifier NOT NULL, actor_entra_object_id varchar(36) NOT NULL, actor_name varchar(255) NOT NULL, decision varchar(40) NOT NULL, review_comment varchar(2000), final_decision bit NOT NULL DEFAULT 0, recorded_at datetimeoffset(6) NOT NULL, CONSTRAINT uk_memo_review_actor UNIQUE (route_step_id, actor_entra_object_id))');
IF OBJECT_ID(N'memo_comment', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_comment (id uniqueidentifier NOT NULL PRIMARY KEY, memo_id uniqueidentifier NOT NULL, text varchar(4000) NOT NULL, refined_text varchar(4000), author varchar(255) NOT NULL, owner_visible bit NOT NULL DEFAULT 1, created_at datetimeoffset(6) NOT NULL)');
IF OBJECT_ID(N'memo_pdf_annotation', N'U') IS NULL
  EXEC(N'CREATE TABLE memo_pdf_annotation (id uniqueidentifier NOT NULL PRIMARY KEY, memo_id uniqueidentifier NOT NULL, page_number int NOT NULL, stroke_data varchar(max) NOT NULL, author varchar(255) NOT NULL, owner_visible bit NOT NULL DEFAULT 1, created_at datetimeoffset(6) NOT NULL)');
IF OBJECT_ID(N'memo_committee', N'U') IS NOT NULL
  EXEC(N'UPDATE memo_committee SET code = ''BNGC'' WHERE code = ''B&GC''');
IF OBJECT_ID(N'memo_committee', N'U') IS NOT NULL
  EXEC(N'INSERT INTO memo_committee (id, code, name, group_type) SELECT NEWID(), ''BOARD'', ''Board'', ''BOARD'' WHERE NOT EXISTS (SELECT 1 FROM memo_committee WHERE code = ''BOARD'')');
