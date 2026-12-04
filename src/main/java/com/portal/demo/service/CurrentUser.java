package com.portal.demo.service;

import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Component
public class CurrentUser {
  private static final List<String> EMAIL_CLAIMS = List.of("preferred_username", "upn", "email");

  private Jwt jwt() {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication != null && authentication.getPrincipal() instanceof Jwt token) return token;
    throw new AccessDeniedException("A signed-in user is required to access the Memo Portal");
  }

  public String email() {
    Jwt token = jwt();
    return EMAIL_CLAIMS.stream()
        .map(token::getClaimAsString)
        .filter(value -> value != null && !value.isBlank())
        .map(String::trim)
        .filter(CurrentUser::isEmailAddress)
        .map(value -> value.toLowerCase(Locale.ROOT))
        .findFirst()
        .orElseThrow(() -> new AccessDeniedException(
            "The authenticated token does not contain a usable email address."));
  }

  /**
   * Microsoft Entra's immutable object identifier.  Unlike an email address or
   * UPN, it remains stable when a user is renamed or moved between domains.
   */
  public String objectId() {
    String value = jwt().getClaimAsString("oid");
    if (value == null || value.isBlank()) {
      throw new AccessDeniedException("The authenticated token does not contain an Entra object ID.");
    }
    try {
      return UUID.fromString(value.trim()).toString();
    } catch (IllegalArgumentException exception) {
      throw new AccessDeniedException("The authenticated token contains an invalid Entra object ID.");
    }
  }

  private static boolean isEmailAddress(String value) {
    try {
      InternetAddress address = new InternetAddress(value, true);
      address.validate();
      return true;
    } catch (AddressException exception) {
      return false;
    }
  }

  public String displayName() {
    return Optional.ofNullable(jwt().getClaimAsString("name")).filter(value -> !value.isBlank()).orElse(email());
  }

  public boolean hasRole(String role) {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    return authentication != null && authentication.getAuthorities().stream()
        .anyMatch(value -> value.getAuthority().equals("ROLE_" + role) || value.getAuthority().equals(role));
  }
}
