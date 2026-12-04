package com.portal.demo.controller;

import com.novabank.memo.dto.ReviewerWorkspaceResponse;
import com.novabank.memo.service.ReviewerWorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewerWorkspaceController {
  private final ReviewerWorkspaceService service;
  public ReviewerWorkspaceController(ReviewerWorkspaceService service) { this.service = service; }
  @GetMapping("/api/reviewer-workspace")
  public ReviewerWorkspaceResponse workspace() { return service.workspace(); }
}
