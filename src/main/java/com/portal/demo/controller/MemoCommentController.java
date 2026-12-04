package com.portal.demo.controller;

import com.novabank.memo.dto.*;
import com.novabank.memo.entity.*;
import com.novabank.memo.enums.RouteStepStatus;
import com.novabank.memo.repository.*;
import com.novabank.memo.service.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/memos/{reference}/comments")
public class MemoCommentController {
  private final MemoRepository memos; private final MemoCommentRepository comments;
  private final CommitteeRepository groups; private final CurrentUser user;
  public MemoCommentController(MemoRepository memos, MemoCommentRepository comments, CommitteeRepository groups, CurrentUser user) {
    this.memos=memos; this.comments=comments; this.groups=groups; this.user=user;
  }
  private Memo memo(String ref){return memos.findByReference(ref).orElseThrow(()->new IllegalArgumentException("Memo not found"));}
  private boolean secretariat(){return user.hasRole("MEMO_SECRETARIAT");}
  private boolean owner(Memo memo){return memo.getOwnerEntraObjectId()!=null&&memo.getOwnerEntraObjectId().equals(user.objectId());}
  private boolean activeReviewer(Memo memo) {
    String target=memo.getRouteSteps().stream().filter(s->s.getStatus()==RouteStepStatus.ACTIVE).map(RouteStep::getTargetName).findFirst().orElse(memo.getStatus().name().equals("BOARD_REVIEW")?"Board":null);
    if(target==null) return false;
    return groups.findByNameIgnoreCase(target).map(group->group.getMembers().stream().anyMatch(member->member.getEntraObjectId()!=null?member.getEntraObjectId().equals(user.objectId()):member.getEmail().equalsIgnoreCase(user.email()))).orElse(false);
  }
  private void requireRead(Memo memo){if(!secretariat()&&!owner(memo)&&!activeReviewer(memo))throw new SecurityException("You are not authorised to access comments on this memo");}
  private void requireReviewer(Memo memo){if(!secretariat()&&!activeReviewer(memo))throw new SecurityException("Only Secretariat or the active committee or Board may comment");}

  @GetMapping
  public List<MemoCommentResponse> list(@PathVariable String reference){
    Memo memo=memo(reference); requireRead(memo); boolean memoOwner=owner(memo);
    return comments.findByMemoOrderByCreatedAtAsc(memo).stream().filter(comment->!memoOwner||(!memo.isHideRawCommentsFromOwner()&&comment.isOwnerVisible())||comment.getRefinedText()!=null)
        .map(comment->new MemoCommentResponse(comment.getId(),memoOwner&&comment.getRefinedText()!=null?comment.getRefinedText():comment.getText(),secretariat()?comment.getRefinedText():null,memoOwner&&comment.getRefinedText()!=null?"Secretariat":comment.getAuthor(),comment.isOwnerVisible(),comment.getCreatedAt())).toList();
  }
  @PostMapping
  public MemoCommentResponse add(@PathVariable String reference,@Valid @RequestBody MemoCommentRequest request){
    Memo memo=memo(reference); requireReviewer(memo);
    MemoComment comment=comments.save(new MemoComment(memo,request.text(),user.displayName(),Boolean.TRUE.equals(request.ownerVisible())));
    return new MemoCommentResponse(comment.getId(),comment.getText(),null,comment.getAuthor(),comment.isOwnerVisible(),comment.getCreatedAt());
  }
  @PutMapping("/{id}/refinement")
  public MemoCommentResponse refine(@PathVariable String reference,@PathVariable UUID id,@RequestBody MemoCommentRequest request){
    if(!secretariat())throw new SecurityException("Secretariat access required"); Memo memo=memo(reference);
    MemoComment comment=comments.findById(id).orElseThrow(()->new IllegalArgumentException("Comment not found"));
    comment.refine(request.text()); comments.save(comment);
    return new MemoCommentResponse(comment.getId(),comment.getText(),comment.getRefinedText(),comment.getAuthor(),comment.isOwnerVisible(),comment.getCreatedAt());
  }
}
