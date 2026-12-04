package com.novabank.memo.dto;

public record MemoCommentResponse(UUID id, String text, String refinedText, String author, boolean ownerVisible, Instant createdAt){}
