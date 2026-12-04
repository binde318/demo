-- Idempotent: every change is checked against the data dictionary first, because
-- databases upgraded before Flyway already have some or all of it applied by hand.
-- Addresses the mail server has rejected. New emails to them are recorded as
-- undeliverable instead of being attempted.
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
  create_table('MEMO_EMAIL_SUPPRESSION', 'CREATE TABLE memo_email_suppression (
    email VARCHAR2(320 CHAR) NOT NULL, reason VARCHAR2(1000 CHAR),
    created_at TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_memo_email_suppression PRIMARY KEY (email))');
END;
/
