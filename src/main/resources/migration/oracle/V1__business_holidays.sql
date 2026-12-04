-- Idempotent: every change is checked against the data dictionary first, because
-- databases upgraded before Flyway already have some or all of it applied by hand.
-- Superseded by V3 (calendar-day SLAs), which drops this table again.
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
  -- Only needed while SLAs were counted in business days (before V3).
  IF NOT has_column('MEMO_SLA_POLICY', 'DEFAULT_SLA_DAYS') THEN
    create_table('MEMO_BUSINESS_HOLIDAY', 'CREATE TABLE memo_business_holiday (
      id RAW(16) NOT NULL,
      holiday_date DATE NOT NULL,
      name VARCHAR2(200 CHAR) NOT NULL,
      CONSTRAINT pk_memo_business_holiday PRIMARY KEY (id),
      CONSTRAINT uk_memo_business_holiday_date UNIQUE (holiday_date))');
  END IF;
END;
/
