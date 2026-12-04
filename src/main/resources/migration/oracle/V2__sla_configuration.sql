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
  -- V3 renames these columns; skip them where the renamed column already exists.
  IF NOT has_column('MEMO_COMMITTEE', 'DEFAULT_SLA_DAYS') THEN
    add_column('MEMO_COMMITTEE', 'DEFAULT_SLA_BUSINESS_DAYS', 'NUMBER(3)');
  END IF;
  IF NOT has_column('MEMO', 'SLA_DAYS') THEN
    add_column('MEMO', 'SLA_BUSINESS_DAYS', 'NUMBER(3)');
  END IF;
  IF NOT has_column('MEMO_ROUTE_STEP', 'SLA_DAYS') THEN
    add_column('MEMO_ROUTE_STEP', 'SLA_BUSINESS_DAYS', 'NUMBER(3)');
  END IF;
  create_table('MEMO_SLA_POLICY', 'CREATE TABLE memo_sla_policy (
    id NUMBER(1) NOT NULL,
    default_business_days NUMBER(3) NOT NULL,
    CONSTRAINT pk_memo_sla_policy PRIMARY KEY (id),
    CONSTRAINT ck_memo_sla_policy_id CHECK (id = 1),
    CONSTRAINT ck_memo_sla_policy_days CHECK (default_business_days BETWEEN 1 AND 365))');
END;
/
