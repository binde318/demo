IF OBJECT_ID(N'memo_route_step', N'U') IS NOT NULL AND COL_LENGTH(N'memo_route_step', N'activated_at') IS NULL
  EXEC(N'ALTER TABLE memo_route_step ADD activated_at datetimeoffset(6)');
