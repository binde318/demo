package com.novabank.memo.dto;

public record AuditEventResponse(Instant occurredAt,String actor,String action,String previousValue,String newValue,String comment) {}
