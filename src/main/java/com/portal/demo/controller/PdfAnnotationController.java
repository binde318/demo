package com.portal.demo.controller;

import com.novabank.memo.dto.PdfAnnotationRequest;
import com.novabank.memo.entity.*;
import com.novabank.memo.enums.RouteStepStatus;
import com.novabank.memo.repository.*;
import com.novabank.memo.service.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/memos/{reference}/annotations")
public class PdfAnnotationController {
  private final MemoRepository memos; private final PdfAnnotationRepository annotations;
  private final CommitteeRepository groups; private final CurrentUser user;
  public PdfAnnotationController(MemoRepository memos, PdfAnnotationRepository annotations, CommitteeRepository groups, CurrentUser user){this.memos=memos;this.annotations=annotations;this.groups=groups;this.user=user;}
  private Memo memo(String reference){return memos.findByReference(reference).orElseThrow(()->new IllegalArgumentException("Memo not found"));}
  private boolean secretariat(){return user.hasRole("MEMO_SECRETARIAT");}
  private boolean owner(Memo memo){return memo.getOwnerEntraObjectId()!=null&&memo.getOwnerEntraObjectId().equals(user.objectId());}
  private boolean activeReviewer(Memo memo){
    String target=memo.getRouteSteps().stream().filter(step->step.getStatus()==RouteStepStatus.ACTIVE).map(RouteStep::getTargetName).findFirst().orElse(memo.getStatus().name().equals("BOARD_REVIEW")?"Board":null);
    return target!=null&&groups.findByNameIgnoreCase(target).map(group->group.getMembers().stream().anyMatch(member->member.getEntraObjectId()!=null?member.getEntraObjectId().equals(user.objectId()):member.getEmail().equalsIgnoreCase(user.email()))).orElse(false);
  }
  private void requireRead(Memo memo){if(!secretariat()&&!owner(memo)&&!activeReviewer(memo))throw new SecurityException("You are not authorised to access annotations on this memo");}
  private void requireReviewer(Memo memo){if(!secretariat()&&!activeReviewer(memo))throw new SecurityException("Only Secretariat or the active committee or Board may annotate");}
  @GetMapping
  public List<PdfAnnotation> list(@PathVariable String reference){Memo memo=memo(reference);requireRead(memo);boolean memoOwner=owner(memo);return annotations.findByMemoOrderByCreatedAtAsc(memo).stream().filter(annotation->!memoOwner||(!memo.isHideRawCommentsFromOwner()&&annotation.isOwnerVisible())).toList();}
  @PostMapping
  public PdfAnnotation add(@PathVariable String reference,@Valid @RequestBody PdfAnnotationRequest request){Memo memo=memo(reference);requireReviewer(memo);return annotations.save(new PdfAnnotation(memo,request.page(),request.strokeData(),user.displayName(),Boolean.TRUE.equals(request.ownerVisible())));}
}
