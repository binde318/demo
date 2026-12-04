package com.novabank.memo.dto;

public record DocumentResponse(UUID id,int versionNumber,String fileName,String contentType,long byteSize,String sha256,String uploadedBy,Instant uploadedAt,boolean signedDocument,boolean supportingDocument) {}
