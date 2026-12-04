-- Idempotent: every change is checked against the data dictionary first, because
-- databases upgraded before Flyway already have some or all of it applied by hand.
-- A database sequence allocates memo numbers atomically across API instances.
DECLARE
  n NUMBER;
BEGIN
  SELECT COUNT(*) INTO n FROM user_sequences WHERE sequence_name = 'MEMO_REFERENCE_SEQ';
  IF n = 0 THEN
    EXECUTE IMMEDIATE 'CREATE SEQUENCE memo_reference_seq START WITH 1 INCREMENT BY 1 NOCACHE NOCYCLE';
  END IF;
END;
/
