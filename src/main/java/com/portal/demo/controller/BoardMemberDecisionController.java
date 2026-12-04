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
@RequestMapping("/api/memos/{reference}/board-member-decision")
public class BoardMemberDecisionController {
  private final MemoRepository memos; private final CommitteeRepository groups; private final MemoReviewRepository reviews; private final CurrentUser user; private final AuditService audit; private final NotificationService notifications;
  public BoardMemberDecisionController(MemoRepository memos, CommitteeRepository groups, MemoReviewRepository reviews, CurrentUser user, AuditService audit, NotificationService notifications){this.memos=memos;this.groups=groups;this.reviews=reviews;this.user=user;this.audit=audit;this.notifications=notifications;}
  @PostMapping
  @Transactional
  public MemoResponse decide(@PathVariable String reference,@Valid @RequestBody MemberDecisionRequest request){
    if(request.decision()==Decision.CONDITIONAL_APPROVED&&(request.comment()==null||request.comment().isBlank())) throw new IllegalArgumentException("Conditional approval requires the conditions");
    Memo memo=memos.findByReference(reference).orElseThrow(()->new IllegalArgumentException("Memo not found"));
    if(memo.getStatus()!=MemoStatus.BOARD_REVIEW)throw new IllegalArgumentException("Memo is not with the Board");
    Committee board=groups.findByCodeIgnoreCase("BOARD").orElseThrow(()->new IllegalArgumentException("Board is not configured"));
    CommitteeMember member=board.getMembers().stream().filter(m->m.getEntraObjectId()!=null?m.getEntraObjectId().equals(user.objectId()):m.getEmail().equalsIgnoreCase(user.email())).findFirst().orElseThrow(()->new SecurityException("Only a Board member may decide"));
    RouteStep step=memo.getRouteSteps().stream().filter(value->value.getType()==RouteStepType.BOARD&&value.getStatus()==RouteStepStatus.ACTIVE).findFirst().orElseThrow(()->new IllegalStateException("The active Board route stage is missing"));
    MemoReview review=reviews.findByStepAndActorObjectId(step,user.objectId()).orElseGet(()->new MemoReview(step,user.objectId(),user.displayName(),request.decision(),request.comment(),member.isChairman()));
    review.update(request.decision(),request.comment(),member.isChairman());
    reviews.save(review);
    audit.log(memo,user.email(),member.isChairman()?"BOARD_CHAIRMAN_DECISION_RECORDED":"BOARD_MEMBER_DECISION_RECORDED",memo.getStatus(),request.decision(),request.comment());
    if(!member.isChairman())return MemoMapper.response(memo);
    if(request.decision()==Decision.CONDITIONAL_APPROVED){memo.setConditionalConditions(request.comment());memo.setStatus(MemoStatus.SECRETARIAT_REVIEW);}
    else if(request.decision()==Decision.APPROVED){step.decide(Decision.APPROVED,request.comment());memo.close(MemoStatus.APPROVED);notifications.notifyOwner(memo,"Memo approved",request.comment());}
    else if(request.decision()==Decision.DECLINED){step.decide(Decision.DECLINED,request.comment());memo.close(MemoStatus.DECLINED);notifications.notifyOwner(memo,"Memo declined",request.comment());}
    else throw new IllegalArgumentException("Board chairman must approve, decline, or conditionally approve");
    return MemoMapper.response(memo);
  }
}
