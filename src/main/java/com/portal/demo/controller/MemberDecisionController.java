package com.portal.demo.controller;

import com.novabank.memo.dto.*;
import com.novabank.memo.entity.*;
import com.novabank.memo.enums.*;
import com.novabank.memo.repository.*;
import com.novabank.memo.service.*;
import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/memos/{reference}/route/{order}/member-decision")
public class MemberDecisionController {
  private final MemoRepository memos; private final CommitteeRepository groups;
  private final MemoService workflow; private final MemoReviewRepository reviews; private final CurrentUser user; private final AuditService audit; private final NotificationService notifications;
  public MemberDecisionController(MemoRepository memos, CommitteeRepository groups, MemoReviewRepository reviews, CurrentUser user, AuditService audit, NotificationService notifications, MemoService workflow) {
    this.workflow=workflow; this.memos=memos; this.groups=groups; this.reviews=reviews; this.user=user; this.audit=audit; this.notifications=notifications;
  }
  @PostMapping
  @Transactional
  public MemoResponse decide(@PathVariable String reference, @PathVariable int order, @Valid @RequestBody MemberDecisionRequest request) {
    if(request.decision()==Decision.CONDITIONAL_APPROVED&&(request.comment()==null||request.comment().isBlank())) throw new IllegalArgumentException("Conditional approval requires the conditions");
    Memo memo=memos.findByReference(reference).orElseThrow(()->new IllegalArgumentException("Memo not found"));
    if(memo.getStatus()!=MemoStatus.PENDING_ROUTE_STEP) throw new IllegalArgumentException("Memo is not awaiting a committee outcome");
    RouteStep step=memo.getRouteSteps().stream().filter(s->s.getStepOrder()==order&&s.getType()==RouteStepType.COMMITTEE&&java.util.Objects.equals(memo.getActiveStepOrder(),order)&&s.getStatus()==RouteStepStatus.ACTIVE).findFirst().orElseThrow(()->new IllegalArgumentException("Route step is not active"));
    Committee group=groups.findByNameIgnoreCase(step.getTargetName()).orElseThrow(()->new SecurityException("Route group is not configured"));
    CommitteeMember member=group.getMembers().stream().filter(m->m.getEntraObjectId()!=null?m.getEntraObjectId().equals(user.objectId()):m.getEmail().equalsIgnoreCase(user.email())).findFirst().orElseThrow(()->new SecurityException("Only an assigned member may record a decision"));
    MemoReview review=reviews.findByStepAndActorObjectId(step,user.objectId()).orElseGet(()->new MemoReview(step,user.objectId(),user.displayName(),request.decision(),request.comment(),member.isChairman()));
    review.update(request.decision(),request.comment(),member.isChairman());
    reviews.save(review);
    audit.log(memo,user.email(),member.isChairman()?"COMMITTEE_CHAIRMAN_DECISION_RECORDED":"COMMITTEE_MEMBER_DECISION_RECORDED",step.getStatus(),request.decision(),request.comment());
    if(!member.isChairman()) return MemoMapper.response(memo);
    if(request.decision()==Decision.CONDITIONAL_APPROVED){memo.setConditionalConditions(request.comment());memo.setStatus(MemoStatus.SECRETARIAT_REVIEW);return MemoMapper.response(memo);}
    if(request.decision()!=Decision.APPROVED&&request.decision()!=Decision.DECLINED) throw new IllegalArgumentException("Chairman must approve, decline, or conditionally approve");
    step.decide(request.decision(),request.comment());
    if(request.decision()==Decision.DECLINED) { memo.close(MemoStatus.DECLINED); notifications.notifyOwner(memo,"Memo declined",request.comment()); }
    else workflow.advance(memo, step);
    return MemoMapper.response(memo);
  }
}
