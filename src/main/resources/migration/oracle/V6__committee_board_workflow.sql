-- Idempotent: every change is checked against the data dictionary first, because
-- databases upgraded before Flyway already have some or all of it applied by hand.
DECLARE
  FUNCTION has_table(t VARCHAR2) RETURN BOOLEAN IS n NUMBER;
  BEGIN SELECT COUNT(*) INTO n FROM user_tables WHERE table_name = t; RETURN n > 0; END;
  FUNCTION has_column(t VARCHAR2, c VARCHAR2) RETURN BOOLEAN IS n NUMBER;
  BEGIN SELECT COUNT(*) INTO n FROM user_tab_columns WHERE table_name = t AND column_name = c; RETURN n > 0; END;
  FUNCTION has_index(i VARCHAR2) RETURN BOOLEAN IS n NUMBER;
  BEGIN SELECT COUNT(*) INTO n FROM user_indexes WHERE index_name = i; RETURN n > 0; END;
  PROCEDURE add_column(t VARCHAR2, c VARCHAR2, definition VARCHAR2) IS
  BEGIN
    IF has_table(t) AND NOT has_column(t, c) THEN
      EXECUTE IMMEDIATE 'ALTER TABLE ' || t || ' ADD (' || c || ' ' || definition || ')';
    END IF;
  END;
  PROCEDURE create_table(t VARCHAR2, ddl VARCHAR2) IS
  BEGIN
    IF NOT has_table(t) THEN EXECUTE IMMEDIATE ddl; END IF;
  END;
  PROCEDURE create_index(t VARCHAR2, i VARCHAR2, ddl VARCHAR2) IS
  BEGIN
    IF has_table(t) AND NOT has_index(i) THEN EXECUTE IMMEDIATE ddl; END IF;
  END;
  PROCEDURE rename_column(t VARCHAR2, old_name VARCHAR2, new_name VARCHAR2) IS
  BEGIN
    IF has_column(t, old_name) AND NOT has_column(t, new_name) THEN
      EXECUTE IMMEDIATE 'ALTER TABLE ' || t || ' RENAME COLUMN ' || old_name || ' TO ' || new_name;
    END IF;
  END;
BEGIN
  add_column('MEMO_COMMITTEE', 'GROUP_TYPE', 'VARCHAR2(20 CHAR) DEFAULT ''COMMITTEE'' NOT NULL');
  add_column('MEMO_COMMITTEE_MEMBER', 'CHAIRMAN', 'NUMBER(1) DEFAULT 0 NOT NULL');
  add_column('MEMO', 'HIDE_WORKFLOW_FROM_OWNER', 'NUMBER(1) DEFAULT 0 NOT NULL');
  add_column('MEMO', 'HIDE_RAW_COMMENTS_FROM_OWNER', 'NUMBER(1) DEFAULT 0 NOT NULL');
  add_column('MEMO', 'STRUCTURED_REQUEST', 'VARCHAR2(4000 CHAR)');
  add_column('MEMO', 'SOURCE_DOCUMENT_MODE', 'VARCHAR2(20 CHAR) DEFAULT ''GENERATED'' NOT NULL');
  add_column('MEMO', 'CONDITIONAL_CONDITIONS', 'VARCHAR2(2000 CHAR)');
  add_column('MEMO', 'REPLACES_MEMO_REFERENCE', 'VARCHAR2(32 CHAR)');
  create_table('MEMO_REVIEW', 'CREATE TABLE memo_review (
    id RAW(16) PRIMARY KEY, route_step_id RAW(16) NOT NULL,
    actor_entra_object_id VARCHAR2(36 CHAR) NOT NULL, actor_name VARCHAR2(255 CHAR) NOT NULL,
    decision VARCHAR2(40 CHAR) NOT NULL, review_comment VARCHAR2(2000 CHAR),
    final_decision NUMBER(1) DEFAULT 0 NOT NULL, recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uk_memo_review_actor UNIQUE (route_step_id, actor_entra_object_id))');
  create_table('MEMO_COMMENT', 'CREATE TABLE memo_comment (
    id RAW(16) PRIMARY KEY, memo_id RAW(16) NOT NULL,
    text VARCHAR2(4000 CHAR) NOT NULL, refined_text VARCHAR2(4000 CHAR), author VARCHAR2(255 CHAR) NOT NULL,
    owner_visible NUMBER(1) DEFAULT 1 NOT NULL, created_at TIMESTAMP WITH TIME ZONE NOT NULL)');
  create_table('MEMO_PDF_ANNOTATION', 'CREATE TABLE memo_pdf_annotation (
    id RAW(16) PRIMARY KEY, memo_id RAW(16) NOT NULL,
    page_number NUMBER(10) NOT NULL, stroke_data CLOB NOT NULL, author VARCHAR2(255 CHAR) NOT NULL,
    owner_visible NUMBER(1) DEFAULT 1 NOT NULL, created_at TIMESTAMP WITH TIME ZONE NOT NULL)');
  IF has_table('MEMO_COMMITTEE') THEN
    EXECUTE IMMEDIATE 'UPDATE memo_committee SET code = ''BNGC'' WHERE code = ''B&GC''';
    EXECUTE IMMEDIATE 'INSERT INTO memo_committee (id, code, name, group_type)
      SELECT SYS_GUID(), ''BOARD'', ''Board'', ''BOARD'' FROM dual
      WHERE NOT EXISTS (SELECT 1 FROM memo_committee WHERE code = ''BOARD'')';
  END IF;
END;
/
