package com.novabank.memo.dto;

import java.util.List;

public record ReviewerWorkspaceResponse(boolean member, List<MemoResponse> pending,
    List<ReviewReceipt> history) {
  public record ReviewReceipt(String reference, String title, String action,
      String decision, String comment, Instant recordedAt) {}
}
