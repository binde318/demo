package com.portal.demo.config;



import java.util.List;

@Configuration
public class CommitteeDefaults {
  private static final List<String[]> DEFAULTS = List.of(
      new String[] {"BCRC", "Board Credit Risk Committee"},
      new String[] {"F&GPC", "Finance & General Purpose Committee"},
      new String[] {"BACC", "Board Audit & Compliance Committee"},
      new String[] {"BNGC", "Board Nominations & Governance Committee"},
      new String[] {"BOARD", "Board"});

  /** Adds the standard committees once, without changing committees already managed by Secretariat. */
  @Bean
  ApplicationRunner seedDefaultCommittees(CommitteeRepository committees) {
    return args -> { committees.findByCodeIgnoreCase("B&GC").ifPresent(legacy -> { legacy.update("BNGC", legacy.getName(), legacy.getDefaultSlaDays()); committees.save(legacy); }); DEFAULTS.forEach(defaultCommittee -> committees.findByCodeIgnoreCase(defaultCommittee[0])
        .orElseGet(() -> { Committee group=new Committee(defaultCommittee[0], defaultCommittee[1]); if("BOARD".equals(defaultCommittee[0])) group.setGroupType(com.novabank.memo.enums.GroupType.BOARD); return committees.save(group); })); };
  }
}
