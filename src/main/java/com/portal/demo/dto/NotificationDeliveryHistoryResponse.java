package com.novabank.memo.dto;

import java.util.List;

/** {@code undeliverable} counts every email for the memo that will not arrive, across all pages. */
public record NotificationDeliveryHistoryResponse(List<NotificationDeliveryResponse> deliveries,
    int page, int size, long totalElements, int totalPages, long undeliverable) {}
