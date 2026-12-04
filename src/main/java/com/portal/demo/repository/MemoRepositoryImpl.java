package com.portal.demo.repository;

import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;

/** Spring Data repository fragment implementation for the reference-number sequence. */
public class MemoRepositoryImpl implements MemoReferenceRepository {
  private final JdbcTemplate jdbc;
  private final DataSource dataSource;

  public MemoRepositoryImpl(JdbcTemplate jdbc, DataSource dataSource) {
    this.jdbc = jdbc;
    this.dataSource = dataSource;
  }

  @Override
  public long nextReferenceNumber() {
    String database = databaseProductName();
    String sql = switch (database) {
      case "oracle" -> "SELECT memo_reference_seq.NEXTVAL FROM dual";
      case "postgresql" -> "SELECT nextval('memo_reference_seq')";
      case "microsoft sql server" -> "SELECT NEXT VALUE FOR memo_reference_seq";
      case "h2" -> "SELECT NEXT VALUE FOR memo_reference_seq";
      default -> throw new IllegalStateException("Unsupported database for memo reference sequence: " + database);
    };
    Long value = jdbc.queryForObject(sql, Long.class);
    if (value == null) throw new IllegalStateException("Memo reference sequence returned no value");
    return value;
  }

  private String databaseProductName() {
    try (Connection connection = dataSource.getConnection()) {
      return connection.getMetaData().getDatabaseProductName().toLowerCase();
    } catch (SQLException error) {
      throw new IllegalStateException("Unable to determine database product", error);
    }
  }
}
