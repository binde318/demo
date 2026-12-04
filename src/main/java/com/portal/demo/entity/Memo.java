package com.portal.demo.entity;

import com.novabank.memo.enums.*;
import jakarta.persistence.*;

@Entity @Table(name="memo", uniqueConstraints=@UniqueConstraint(name="uk_memo_reference", columnNames="reference"))
public class Memo {
  @Id @GeneratedValue(strategy=GenerationType.UUID) private UUID id;
  @Column(nullable=false, updatable=false) private String reference;
  @Column(nullable=false) private String title;
  @Column(nullable=false) private String department;
  @Column(nullable=false) private String ownerName;
  @Column(nullable=false) private String ownerEmail;
  /** Immutable Microsoft Entra object ID used to authorize the memo owner. */
  @Column(name="owner_entra_object_id", length=36) private String ownerEntraObjectId;
  @Column(length=4000) private String description;
  @Column(length=2000) private String decisionRequested;
  @Enumerated(EnumType.STRING) @Column(nullable=false) private MemoStatus status;
  @Enumerated(EnumType.STRING) private Decision legalDecision;
  @Column(length=2000) private String legalComment;
  private boolean boardEscalationRequired;
  private boolean hideWorkflowFromOwner;
  private boolean hideRawCommentsFromOwner;
  @Column(length=4000) private String structuredRequest;
  @Column(length=20) private String sourceDocumentMode="GENERATED";
  @Column(length=2000) private String conditionalConditions;
  @Column(name="replaces_memo_reference",length=32) private String replacesMemoReference;
  private Integer slaDays;
  private Integer activeStepOrder;
  private Instant submittedAt; private Instant stageStartedAt; private Instant dueAt; private Instant closedAt;
  @Version private long version;
  @OneToMany(mappedBy="memo", cascade=CascadeType.ALL, orphanRemoval=true) @OrderBy("stepOrder ASC") private List<RouteStep> routeSteps=new ArrayList<>();
  protected Memo() {}
  public Memo(String reference,String title,String department,String ownerName,String ownerEmail,String description,String decisionRequested){this.reference=reference;this.title=title;this.department=department;this.ownerName=ownerName;this.ownerEmail=ownerEmail;this.description=description;this.decisionRequested=decisionRequested;this.status=MemoStatus.SECRETARIAT_REVIEW;this.submittedAt=Instant.now();this.stageStartedAt=submittedAt;}
  public UUID getId(){return id;} public String getReference(){return reference;} public String getTitle(){return title;} public String getDepartment(){return department;} public String getOwnerName(){return ownerName;} public String getOwnerEmail(){return ownerEmail;} public String getOwnerEntraObjectId(){return ownerEntraObjectId;} public String getDescription(){return description;} public String getDecisionRequested(){return decisionRequested;} public Integer getSlaDays(){return slaDays;} public MemoStatus getStatus(){return status;} public Decision getLegalDecision(){return legalDecision;} public String getLegalComment(){return legalComment;} public boolean isBoardEscalationRequired(){return boardEscalationRequired;} public boolean isHideWorkflowFromOwner(){return hideWorkflowFromOwner;} public boolean isHideRawCommentsFromOwner(){return hideRawCommentsFromOwner;} public String getStructuredRequest(){return structuredRequest;} public String getReplacesMemoReference(){return replacesMemoReference;} public Integer getActiveStepOrder(){return activeStepOrder;} public Instant getSubmittedAt(){return submittedAt;} public Instant getStageStartedAt(){return stageStartedAt;} public Instant getDueAt(){return dueAt;} public Instant getClosedAt(){return closedAt;} public List<RouteStep> getRouteSteps(){return routeSteps;}
  public void setOwnerEntraObjectId(String value){ownerEntraObjectId=value;} public void revise(String newTitle,String newDepartment,String newDescription,String newDecisionRequested){title=newTitle;department=newDepartment;description=newDescription;decisionRequested=newDecisionRequested;} public void setLegal(Decision decision,String comment){legalDecision=decision;legalComment=comment;} public void setSlaDays(Integer value){slaDays=value;} public void setBoardEscalationRequired(boolean value){boardEscalationRequired=value;} public void setVisibility(boolean workflow,boolean comments){hideWorkflowFromOwner=workflow;hideRawCommentsFromOwner=comments;} public void setStructuredRequest(String value){structuredRequest=value;} public void setReplacesMemoReference(String value){replacesMemoReference=value;} public void setStatus(MemoStatus value){status=value;stageStartedAt=Instant.now();} public void setDueAt(Instant value){dueAt=value;} public void setActiveStepOrder(Integer value){activeStepOrder=value;} public void close(MemoStatus value){status=value;closedAt=Instant.now();activeStepOrder=null;} public void replaceRoute(List<RouteStep> steps){routeSteps.clear();routeSteps.addAll(steps);steps.forEach(s->s.setMemo(this));} public void replaceQueuedRoute(List<RouteStep> steps){routeSteps.stream().filter(step->step.getStatus()==RouteStepStatus.QUEUED).forEach(RouteStep::supersede);int next=routeSteps.stream().mapToInt(RouteStep::getStepOrder).max().orElse(0)+1;for(RouteStep step:steps){step.setStepOrder(next++);step.setMemo(this);routeSteps.add(step);}}
  public String getConditionalConditions(){return conditionalConditions;}
  public String getSourceDocumentMode(){return sourceDocumentMode;}
  public void setConditionalConditions(String value){conditionalConditions=value;}
  public void setSourceDocumentMode(String value){sourceDocumentMode="UPLOADED".equalsIgnoreCase(value)?"UPLOADED":"GENERATED";}
}
