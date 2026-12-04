package com.portal.demo.repository;

import com.novabank.memo.entity.Memo;
import com.novabank.memo.enums.MemoStatus;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface MemoRepository extends JpaRepository<Memo, UUID>, MemoReferenceRepository {
  @EntityGraph(attributePaths = "routeSteps")
  Optional<Memo> findByReference(String reference);
  Optional<Memo> findFirstByReplacesMemoReference(String replacesMemoReference);
  @EntityGraph(attributePaths="routeSteps")
  @Query("select distinct m from Memo m where m.ownerEntraObjectId = :objectId or (m.ownerEntraObjectId is null and lower(trim(m.ownerEmail)) = lower(trim(:email))) or exists (select 1 from RouteStep step, CommitteeMember member where step.memo = m and step.type in (com.novabank.memo.enums.RouteStepType.COMMITTEE, com.novabank.memo.enums.RouteStepType.BOARD) and step.status in (com.novabank.memo.enums.RouteStepStatus.ACTIVE, com.novabank.memo.enums.RouteStepStatus.DEFERRED) and ((step.type = com.novabank.memo.enums.RouteStepType.BOARD and upper(member.committee.code) = 'BOARD') or (step.type = com.novabank.memo.enums.RouteStepType.COMMITTEE and lower(trim(step.targetName)) = lower(trim(member.committee.name)))) and (member.entraObjectId = :objectId or (member.entraObjectId is null and lower(trim(member.email)) = lower(trim(:email))))) order by m.submittedAt desc")
  List<Memo> findVisibleToUser(@Param("objectId") String objectId, @Param("email") String email);
  @Override @EntityGraph(attributePaths="routeSteps") List<Memo> findAll();
  List<Memo> findByStatusIn(Collection<MemoStatus> statuses);
  @EntityGraph(attributePaths="routeSteps") @Query("select m from Memo m where m.status in :statuses")
  List<Memo> findReminderCandidates(@Param("statuses") Collection<MemoStatus> statuses);
}
