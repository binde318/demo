

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.SQLException;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Creates database objects which are deliberately outside the JPA entity model.
 *
 * <p>Hibernate creates the entity tables, foreign keys, and entity-declared unique constraints when
 * {@code spring.jpa.hibernate.ddl-auto=create}. Oracle sequences, expression indexes, and the SLA
 * policy check constraints are not represented by the entity mappings, so this initializer makes a
 * new Oracle schema runnable without a separately executed SQL script. Every operation is idempotent
 * and is also safe on subsequent starts with {@code ddl-auto=validate}.
 */
@Configuration
public class DatabaseBootstrap {
  private static final Pattern MEMO_REFERENCE = Pattern.compile("^MEM-\\d{4}-(\\d+)$");

  @Bean
  @Order(Ordered.HIGHEST_PRECEDENCE)
  ApplicationRunner initializeDatabaseObjects(
      DataSource dataSource, @Value("${app.sla.days:5}") int configuredSlaDays) {
    return args -> {
      JdbcTemplate jdbc = new JdbcTemplate(dataSource);
      String database = databaseProductName(dataSource);
      if (database.contains("oracle")) createOracleObjects(jdbc, Math.max(1, configuredSlaDays));
      else if (database.contains("postgresql")) createPostgresObjects(jdbc, Math.max(1, configuredSlaDays));
      else if (database.contains("microsoft sql server")) createSqlServerObjects(jdbc, Math.max(1, configuredSlaDays));
      else if (database.contains("h2")) jdbc.execute("CREATE SEQUENCE IF NOT EXISTS memo_reference_seq START WITH 1 INCREMENT BY 1");
      else return;
      alignReferenceSequence(jdbc, database);
    };
  }

  private String databaseProductName(DataSource dataSource) throws SQLException {
    try (Connection connection = dataSource.getConnection()) {
      DatabaseMetaData metadata = connection.getMetaData();
      return metadata.getDatabaseProductName().toLowerCase();
    }
  }

  private void createPostgresObjects(JdbcTemplate jdbc, int configuredSlaDays) {
    jdbc.execute("CREATE SEQUENCE IF NOT EXISTS memo_reference_seq START WITH 1 INCREMENT BY 1");
    createCommonIndexes(jdbc);
    jdbc.update("INSERT INTO memo_sla_policy (id, default_sla_days) SELECT 1, ? "
            + "WHERE NOT EXISTS (SELECT 1 FROM memo_sla_policy WHERE id = 1)", configuredSlaDays);
  }

  private void createSqlServerObjects(JdbcTemplate jdbc, int configuredSlaDays) {
    jdbc.execute("IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = 'memo_reference_seq') "
        + "CREATE SEQUENCE memo_reference_seq AS BIGINT START WITH 1 INCREMENT BY 1");
    createCommonIndexes(jdbc);
    jdbc.update("IF NOT EXISTS (SELECT 1 FROM memo_sla_policy WHERE id = 1) "
        + "INSERT INTO memo_sla_policy (id, default_sla_days) VALUES (1, ?)", configuredSlaDays);
  }

  private void createCommonIndexes(JdbcTemplate jdbc) {
    createIndexIgnoringAlreadyExists(jdbc, "CREATE INDEX ix_memo_owner_entra_object_id ON memo (owner_entra_object_id)");
    createIndexIgnoringAlreadyExists(jdbc, "CREATE INDEX ix_memo_owner_email_normalized ON memo (owner_email)");
    createIndexIgnoringAlreadyExists(jdbc, "CREATE INDEX ix_memo_committee_member_entra_id ON memo_committee_member (entra_object_id)");
  }

  private void createIndexIgnoringAlreadyExists(JdbcTemplate jdbc, String sql) {
    try { jdbc.execute(sql); } catch (DataAccessException ignored) { }
  }

  private void createOracleObjects(JdbcTemplate jdbc, int configuredSlaDays) {
    createSequenceIfMissing(jdbc);
    reconcileOracleRouteStepTypeConstraint(jdbc);
    createIndexIfMissing(jdbc, "IX_MEMO_OWNER_ENTRA_OBJECT_ID",
        "CREATE INDEX ix_memo_owner_entra_object_id ON memo (owner_entra_object_id)");
    createIndexIfMissing(jdbc, "IX_MEMO_OWNER_EMAIL_NORMALIZED",
        "CREATE INDEX ix_memo_owner_email_normalized ON memo (LOWER(TRIM(owner_email)))");
    createIndexIfMissing(jdbc, "IX_MEMO_COMMITTEE_MEMBER_ENTRA_ID",
        "CREATE INDEX ix_memo_committee_member_entra_id ON memo_committee_member (entra_object_id)");

    createConstraintIfMissing(jdbc, "CK_MEMO_SLA_POLICY_ID",
        "ALTER TABLE memo_sla_policy ADD CONSTRAINT ck_memo_sla_policy_id CHECK (id = 1)");
    createConstraintIfMissing(jdbc, "CK_MEMO_SLA_POLICY_DAYS",
        "ALTER TABLE memo_sla_policy ADD CONSTRAINT ck_memo_sla_policy_days "
            + "CHECK (default_sla_days BETWEEN 1 AND 365)");
    jdbc.update("INSERT INTO memo_sla_policy (id, default_sla_days) "
            + "SELECT 1, ? FROM dual WHERE NOT EXISTS (SELECT 1 FROM memo_sla_policy WHERE id = 1)",
        configuredSlaDays);
  }

  /** Older Oracle schemas have a generated enum check from before BOARD was a route-step type. */
  void reconcileOracleRouteStepTypeConstraint(JdbcTemplate jdbc) {
    List<String> legacyNames = jdbc.query(
        "SELECT constraint_name, search_condition_vc FROM user_constraints "
            + "WHERE table_name = 'MEMO_ROUTE_STEP' AND constraint_type = 'C'",
        (rs, row) -> {
          String condition = rs.getString("search_condition_vc");
          if (condition == null) return null;
          String normalized = condition.toUpperCase().replaceAll("[\\s\"]", "");
          if (!normalized.equals("TYPEIN('COMMITTEE','PERSON')")
              && !normalized.equals("TYPEIN('PERSON','COMMITTEE')")) return null;
          return rs.getString("constraint_name");
        }).stream().filter(java.util.Objects::nonNull).toList();
    if (legacyNames.isEmpty()) return;

    // Add the current check first, so there is no interval without type validation.
    createConstraintIfMissing(jdbc, "CK_MEMO_ROUTE_STEP_TYPE",
        "ALTER TABLE memo_route_step ADD CONSTRAINT ck_memo_route_step_type "
            + "CHECK (type IN ('COMMITTEE', 'PERSON', 'BOARD'))");
    for (String name : legacyNames) {
      // Constraint names came from Oracle metadata, but still restrict SQL interpolation.
      if (!name.matches("[A-Z][A-Z0-9_$#]*"))
        throw new IllegalStateException("Unexpected Oracle constraint name: " + name);
      try {
        jdbc.execute("ALTER TABLE memo_route_step DROP CONSTRAINT " + name);
      } catch (DataAccessException error) {
        if (objectExists(jdbc, "SELECT COUNT(*) FROM user_constraints WHERE constraint_name = ?", name))
          throw error;
      }
    }
  }

  private void createSequenceIfMissing(JdbcTemplate jdbc) {
    createIfMissing(jdbc, () -> objectExists(jdbc,
            "SELECT COUNT(*) FROM user_sequences WHERE sequence_name = ?", "MEMO_REFERENCE_SEQ"),
        "CREATE SEQUENCE memo_reference_seq START WITH 1 INCREMENT BY 1 NOCACHE NOCYCLE");
  }

  /**
   * Older releases allocated the suffix from a memo count. Advance the shared sequence past every
   * existing suffix before this instance becomes ready. NEXTVAL is atomic across app instances;
   * consuming values rather than restarting the sequence cannot move it backwards during a rollout.
   */
  void alignReferenceSequence(JdbcTemplate jdbc, String database) {
    long highestSuffix = jdbc.query("SELECT reference FROM memo", result -> {
      long highest = 0;
      while (result.next()) {
        String reference = result.getString(1);
        if (reference == null) continue;
        Matcher match = MEMO_REFERENCE.matcher(reference);
        if (!match.matches()) continue;
        try {
          highest = Math.max(highest, Long.parseLong(match.group(1)));
        } catch (NumberFormatException error) {
          throw new IllegalStateException("Memo reference suffix exceeds the supported sequence range", error);
        }
      }
      return highest;
    });
    String nextValueSql;
    if (database.contains("oracle")) nextValueSql = "SELECT memo_reference_seq.NEXTVAL FROM dual";
    else if (database.contains("postgresql")) nextValueSql = "SELECT nextval('memo_reference_seq')";
    else if (database.contains("microsoft sql server") || database.contains("h2"))
      nextValueSql = "SELECT NEXT VALUE FOR memo_reference_seq";
    else throw new IllegalStateException("Unsupported database for memo reference sequence: " + database);

    Long value;
    do {
      value = jdbc.queryForObject(nextValueSql, Long.class);
      if (value == null) throw new IllegalStateException("Memo reference sequence returned no value");
    } while (value <= highestSuffix);
  }

  private void createIndexIfMissing(JdbcTemplate jdbc, String name, String sql) {
    createIfMissing(jdbc,
        () -> objectExists(jdbc, "SELECT COUNT(*) FROM user_indexes WHERE index_name = ?", name), sql);
  }

  private void createConstraintIfMissing(JdbcTemplate jdbc, String name, String sql) {
    createIfMissing(jdbc,
        () -> objectExists(jdbc, "SELECT COUNT(*) FROM user_constraints WHERE constraint_name = ?", name), sql);
  }

  private boolean objectExists(JdbcTemplate jdbc, String sql, String name) {
    Integer count = jdbc.queryForObject(sql, Integer.class, name);
    return count != null && count > 0;
  }

  /** A second new application instance may finish the same DDL between our check and create. */
  private void createIfMissing(JdbcTemplate jdbc, BooleanSupplier exists, String sql) {
    if (exists.getAsBoolean()) return;
    try {
      jdbc.execute(sql);
    } catch (DataAccessException error) {
      if (!exists.getAsBoolean()) throw error;
    }
  }
}
