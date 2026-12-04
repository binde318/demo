package com.portal.demo.service;

import com.novabank.memo.dto.ReviewerWorkspaceResponse;
import com.novabank.memo.dto.ReviewerWorkspaceResponse.ReviewReceipt;
import com.novabank.memo.entity.*;
import com.novabank.memo.enums.*;
import com.novabank.memo.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A personal work queue; this does not grant document access or decision authority. */
@Service
@Transactional(readOnly = true)
public class ReviewerWorkspaceService {
  private final CommitteeRepository groups;
  private final MemoRepository memos;
  private final MemoReviewRepository reviews;
  private final AuditEventRepository events;
  private final CurrentUser user;
  private static final Set<String> REVIEW_ACTIONS = Set.of(
      "COMMITTEE_MEMBER_DECISION_RECORDED", "COMMITTEE_CHAIRMAN_DECISION_RECORDED",
      "BOARD_MEMBER_DECISION_RECORDED", "BOARD_CHAIRMAN_DECISION_RECORDED",
      "ROUTE_STEP_RETURNED", "ROUTE_STEP_DEFERRED");

  public ReviewerWorkspaceService(CommitteeRepository groups, MemoRepository memos,
      MemoReviewRepository reviews, AuditEventRepository events, CurrentUser user) {
    this.groups = groups; this.memos = memos; this.reviews = reviews;
    this.events = events; this.user = user;
  }

  public ReviewerWorkspaceResponse workspace() {
    String objectId = user.objectId(), email = user.email();
    List<Committee> memberships = groups.findAllWithMembers().stream()
        .filter(group -> group.getMembers().stream().anyMatch(member ->
            member.getEntraObjectId() != null ? member.getEntraObjectId().equals(objectId)
                : member.getEmail().equalsIgnoreCase(email))).toList();
    if (memberships.isEmpty()) return new ReviewerWorkspaceResponse(false, List.of(), List.of());
    var pending = memos.findVisibleToUser(objectId, email).stream()
        .filter(memo -> memo.getStatus() == MemoStatus.PENDING_ROUTE_STEP || memo.getStatus() == MemoStatus.BOARD_REVIEW)
        .filter(memo -> memo.getRouteSteps().stream().anyMatch(step ->
            step.getStatus() == RouteStepStatus.ACTIVE && Objects.equals(memo.getActiveStepOrder(), step.getStepOrder())
            && memberships.stream().anyMatch(group -> step.getType() == RouteStepType.BOARD
                ? "BOARD".equalsIgnoreCase(group.getCode()) : group.getName().equalsIgnoreCase(step.getTargetName()))
            && reviews.findByStepAndActorObjectId(step, objectId)
                .map(review -> review.getRecordedAt().isBefore(memo.getStageStartedAt())).orElse(true)))
        .sorted(Comparator.comparing(Memo::getDueAt, Comparator.nullsLast(Comparator.naturalOrder())))
        .map(MemoMapper::response).toList();
    // Audit receipts retain each personal decision, including returns and deferrals.
    // Do not expose other reviewers' comments or confer access to closed documents.
    var history = events.findByActorEntraObjectIdAndActionInOrderByOccurredAtDesc(objectId, REVIEW_ACTIONS).stream()
        .map(event -> new ReviewReceipt(event.getMemo().getReference(), event.getMemo().getTitle(),
            event.getAction(), event.getAction().equals("ROUTE_STEP_RETURNED") ? "RETURNED"
                : event.getAction().equals("ROUTE_STEP_DEFERRED") ? "DEFERRED" : event.getNewValue(),
            event.getComment(), event.getOccurredAt())).toList();
    return new ReviewerWorkspaceResponse(true, pending, history);
  }
}
