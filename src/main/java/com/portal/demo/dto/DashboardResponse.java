package com.novabank.memo.dto;

public record DashboardResponse(long active, long deferred, long overdue, long approvedThisMonth) {}
