package com.novabank.memo.dto;
import com.novabank.memo.enums.*;

public record MemoResponse(UUID id,String reference,String title,String department,String ownerName,String ownerEmail,String description,String decisionRequested,Integer slaDays,MemoStatus status,Decision legalDecision,String legalComment,boolean boardEscalationRequired,boolean hideWorkflowFromOwner,boolean hideRawCommentsFromOwner,String replacesMemoReference,String structuredRequest,String sourceDocumentMode,String conditionalConditions,Integer activeStepOrder,Instant submittedAt,Instant stageStartedAt,Instant dueAt,Instant closedAt,boolean attachmentPending,List<RouteStepResponse> route) {}
