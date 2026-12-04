package com.portal.demo.controller;

import com.novabank.memo.service.AzureDirectoryService;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** Lightweight protected endpoint used to verify a browser session before loading portal data. */
@RestController
public class SessionController {
  private final AzureDirectoryService directory;
  public SessionController(AzureDirectoryService directory) { this.directory=directory; }
  @GetMapping("/api/session")
  public Map<String, Object> session(Authentication authentication) {
    // Spring Security has already validated the bearer token before this handler runs.
    List<String> roles = authentication.getAuthorities().stream()
        .map(GrantedAuthority::getAuthority)
        .toList();
    Jwt jwt = authentication.getPrincipal() instanceof Jwt token ? token : null;
    String department = departmentClaim(jwt);
    if (department.isBlank() && jwt != null) {
      String objectId = jwt.getClaimAsString("oid");
      String userId = objectId == null || objectId.isBlank()
          ? jwt.getClaimAsString("preferred_username") : objectId;
      department = directory.departmentFor(userId);
      if (department.isBlank()) {
        String username = jwt.getClaimAsString("preferred_username");
        if (username == null || username.isBlank()) username = jwt.getClaimAsString("upn");
        if (username != null && !username.equals(userId)) department = directory.departmentFor(username);
      }
    }
    return Map.of("authenticated", true, "roles", roles, "department", department);
  }

  private String departmentClaim(Jwt jwt) {
    if (jwt == null) return "";
    Object direct = jwt.getClaims().get("department");
    if (direct instanceof String value && !value.isBlank()) return value.trim();
    return jwt.getClaims().entrySet().stream()
        .filter(entry -> entry.getKey().toLowerCase().endsWith("department"))
        .map(Map.Entry::getValue)
        .filter(String.class::isInstance)
        .map(String.class::cast)
        .map(String::trim)
        .filter(value -> !value.isBlank())
        .findFirst().orElse("");
  }
}
