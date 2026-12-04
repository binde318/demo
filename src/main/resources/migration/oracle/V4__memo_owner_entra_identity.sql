-- Idempotent: every change is checked against the data dictionary first, because
-- databases upgraded before Flyway already have some or all of it applied by hand.
-- The owner Entra object ID stays nullable: older rows keep using their normalized
-- email until an operator maps them to an Entra account.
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
  add_column('MEMO', 'OWNER_ENTRA_OBJECT_ID', 'VARCHAR2(36 CHAR)');
  create_index('MEMO', 'IX_MEMO_OWNER_ENTRA_OBJECT_ID',
    'CREATE INDEX ix_memo_owner_entra_object_id ON memo (owner_entra_object_id)');
  create_index('MEMO', 'IX_MEMO_OWNER_EMAIL_NORMALIZED',
    'CREATE INDEX ix_memo_owner_email_normalized ON memo (LOWER(TRIM(owner_email)))');
  -- Only case and whitespace change; ownership and notification targets do not.
  IF has_table('MEMO') THEN
    EXECUTE IMMEDIATE 'UPDATE memo SET owner_email = LOWER(TRIM(owner_email))
      WHERE owner_email IS NOT NULL AND owner_email <> LOWER(TRIM(owner_email))';
  END IF;
END;
/
