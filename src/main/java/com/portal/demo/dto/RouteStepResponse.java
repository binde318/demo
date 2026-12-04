package com.novabank.memo.dto;
import com.novabank.memo.enums.*;

public record RouteStepResponse(UUID id,int stepOrder,RouteStepType type,String targetName,RouteStepStatus status,Integer slaDays,Instant dueAt,LocalDate nextMeetingDate,Decision decision,String comment,Instant activatedAt,Instant decidedAt) {}
