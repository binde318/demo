package com.novabank.memo.dto;

public record MemoDetailsResponse(MemoResponse memo,List<DocumentResponse> documents,List<AuditEventResponse> auditTrail,boolean canUploadDocument,String replacedByMemoReference,boolean canReviewStage,boolean stageChairman) {}
