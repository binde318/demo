DECLARE
  table_count NUMBER;
  column_count NUMBER;
BEGIN
  SELECT COUNT(*) INTO table_count FROM user_tables WHERE table_name = 'MEMO_ROUTE_STEP';
  SELECT COUNT(*) INTO column_count FROM user_tab_columns WHERE table_name = 'MEMO_ROUTE_STEP' AND column_name = 'ACTIVATED_AT';
  IF table_count > 0 AND column_count = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE memo_route_step ADD activated_at TIMESTAMP(6) WITH TIME ZONE';
  END IF;
END;
/
