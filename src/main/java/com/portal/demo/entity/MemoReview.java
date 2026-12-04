package com.portal.demo.entity;

import com.novabank.memo.enums.Decision;
import jakarta.persistence.*;

@Entity @Table(name="memo_review", uniqueConstraints=@UniqueConstraint(name="uk_memo_review_actor",columnNames={"route_step_id","actor_entra_object_id"}))
public class MemoReview { @Id @GeneratedValue(strategy=GenerationType.UUID) private UUID id; @ManyToOne(fetch=FetchType.LAZY) @JoinColumn(name="route_step_id",nullable=false) private RouteStep step; @Column(name="actor_entra_object_id",nullable=false,length=36) private String actorObjectId; @Column(nullable=false) private String actorName; @Enumerated(EnumType.STRING) @Column(nullable=false) private Decision decision; @Column(name="review_comment",length=2000) private String comment; private boolean finalDecision; private Instant recordedAt=Instant.now(); protected MemoReview(){} public MemoReview(RouteStep step,String oid,String name,Decision decision,String comment,boolean finalDecision){this.step=step;actorObjectId=oid;actorName=name;this.decision=decision;this.comment=comment;this.finalDecision=finalDecision;} public void update(Decision value,String text,boolean chairman){decision=value;comment=text;finalDecision=chairman;recordedAt=Instant.now();} public Instant getRecordedAt(){return recordedAt;} public Decision getDecision(){return decision;} }
