package com.portal.demo.repository;

import com.novabank.memo.entity.Committee;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface CommitteeRepository extends JpaRepository<Committee, UUID> {
  record RouteOption(String code, String name, Integer defaultSlaDays) {}

  List<RouteOption> findByGroupTypeOrderByName(com.novabank.memo.enums.GroupType groupType);

  @EntityGraph(attributePaths = "members")
  Optional<Committee> findByNameIgnoreCase(String name);
  @EntityGraph(attributePaths = "members")
  Optional<Committee> findByCodeIgnoreCase(String code);

  @EntityGraph(attributePaths = "members")
  @Query("select distinct committee from Committee committee order by committee.name")
  List<Committee> findAllWithMembers();
}
