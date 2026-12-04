package com.novabank.memo.dto;

import java.time.Instant;
import java.util.UUID;

public record NotificationDeliveryResponse(UUID id, String recipient, String subject, String status,
    int attempts, Instant lastAttemptAt, String error, Instant createdAt, Instant nextAttemptAt) {}
