package com.portal.demo.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.novabank.memo.dto.DirectoryUserResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Looks up people in Microsoft Entra ID using the portal application's Graph permission. */
@Service
public class AzureDirectoryService {
  private static final String GRAPH = "https://graph.microsoft.com/v1.0";
  private final RestClient client;
  private final String tenant, clientId, clientSecret;
  private final boolean enabled;
  private final java.util.Map<String, CachedLookup> mailboxes = new java.util.concurrent.ConcurrentHashMap<>();
  private record CachedLookup(boolean exists, java.time.Instant expiresAt) {}

  @org.springframework.beans.factory.annotation.Autowired
  public AzureDirectoryService(
      @Value("${app.directory.enabled:true}") boolean enabled,
      @Value("${app.directory.tenant-id:}") String tenant,
      @Value("${app.directory.client-id:}") String clientId,
      @Value("${app.directory.client-secret:}") String clientSecret) {
    this(RestClient.create(), enabled, tenant, clientId, clientSecret);
  }

  AzureDirectoryService(RestClient client, boolean enabled, String tenant, String clientId, String clientSecret) {
    this.client = client;
    this.enabled = enabled;
    this.tenant = tenant;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  public List<DirectoryUserResponse> search(String query) {
    String term = query == null ? "" : query.trim();
    if (term.length() < 2) return List.of();
    if (!enabled || tenant.isBlank() || clientId.isBlank() || clientSecret.isBlank())
      throw new IllegalStateException("Microsoft Entra directory search is not configured.");
    try {
      String filter = "accountEnabled eq true and (startsWith(displayName,'" + odata(term) + "') or startsWith(mail,'" + odata(term) + "') or startsWith(userPrincipalName,'" + odata(term) + "'))";
      JsonNode response = client.get()
          .uri(URI.create(GRAPH + "/users?$select=id,displayName,mail,userPrincipalName&$top=20&$filter=" + encode(filter)))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token())
          .retrieve().body(JsonNode.class);
      List<DirectoryUserResponse> results = new ArrayList<>();
      if (response != null && response.path("value").isArray()) for (JsonNode user : response.path("value")) {
        String email = user.path("mail").asText(user.path("userPrincipalName").asText()).trim();
        if (!email.isBlank()) results.add(new DirectoryUserResponse(user.path("id").asText(), user.path("displayName").asText(email), email));
      }
      return results;
    } catch (RestClientResponseException error) {
      if (error.getStatusCode().value() == 403)
        throw new IllegalStateException("Microsoft Entra denied directory search. Grant the portal app Microsoft Graph User.Read.All or Directory.Read.All application permission.");
      throw new IllegalStateException("Microsoft Entra directory search is temporarily unavailable.");
    } catch (Exception error) {
      throw new IllegalStateException("Microsoft Entra directory search is temporarily unavailable.");
    }
  }

  private record CachedDepartments(List<String> values, java.time.Instant expiresAt) {}
  private volatile CachedDepartments departmentsCache;

  /** Collect every distinct department, including directories with more than one page of users. */
  public synchronized List<String> departments() {
    if (departmentsCache != null && departmentsCache.expiresAt().isAfter(java.time.Instant.now()))
      return departmentsCache.values();
    if (!enabled || tenant.isBlank() || clientId.isBlank() || clientSecret.isBlank())
      throw new IllegalStateException("Microsoft Entra department lookup is not configured.");
    try {
      String accessToken = token();
      java.util.Set<String> values = new java.util.TreeSet<>(String.CASE_INSENSITIVE_ORDER);
      String next = GRAPH + "/users?$select=department&$top=999";
      while (!next.isBlank()) {
        if (!next.startsWith(GRAPH + "/users?")) throw new IllegalStateException("Invalid directory continuation URL");
        JsonNode response = client.get().uri(URI.create(next))
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken).retrieve().body(JsonNode.class);
        if (response == null || !response.path("value").isArray())
          throw new IllegalStateException("Invalid directory response");
        for (JsonNode entry : response.path("value")) {
          String value = entry.path("department").asText("").trim();
          if (!value.isBlank()) values.add(value);
        }
        next = response.path("@odata.nextLink").asText("");
      }
      List<String> result = List.copyOf(values);
      departmentsCache = new CachedDepartments(result, java.time.Instant.now().plusSeconds(900));
      return result;
    } catch (RestClientResponseException error) {
      if (error.getStatusCode().value() == 403)
        throw new IllegalStateException("Microsoft Entra denied department lookup. The portal needs Microsoft Graph User.Read.All application permission with admin consent.");
      throw new IllegalStateException("Microsoft Entra departments are temporarily unavailable.");
    } catch (RestClientException error) {
      throw new IllegalStateException("Microsoft Entra departments are temporarily unavailable.");
    }
  }

  /** Returns the signed-in user's Entra department without making login depend on Graph availability. */
  public String departmentFor(String userId) {
    if (userId == null || userId.isBlank() || !enabled || tenant.isBlank() || clientId.isBlank() || clientSecret.isBlank()) return "";
    try {
      JsonNode response = client.get()
          .uri(URI.create(GRAPH + "/users/" + encode(userId) + "?$select=department"))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token())
          .retrieve().body(JsonNode.class);
      if (response != null) return response.path("department").asText("").trim();
    } catch (Exception ignored) {
      // A missing Graph permission or a transient outage must not block portal sign-in.
    }
    return "";
  }

  /**
   * Whether an address belongs to an enabled user, a shared mailbox or a mail-enabled group in
   * Entra. Empty when the directory cannot answer (not configured, no permission, outage), so
   * callers fall back to simply sending. Answers are cached for an hour.
   */
  public java.util.Optional<Boolean> mailboxExists(String email) {
    if (email == null || email.isBlank() || !enabled || tenant.isBlank() || clientId.isBlank() || clientSecret.isBlank())
      return java.util.Optional.empty();
    String address = email.trim().toLowerCase(java.util.Locale.ROOT);
    CachedLookup cached = mailboxes.get(address);
    if (cached != null && cached.expiresAt().isAfter(java.time.Instant.now())) return java.util.Optional.of(cached.exists());
    try {
      String token = token();
      String smtp = "proxyAddresses/any(p:p eq 'smtp:" + odata(address) + "')";
      JsonNode users = advancedQuery(token, "/users?$count=true&$select=id,accountEnabled&$filter="
          + encode("mail eq '" + odata(address) + "' or userPrincipalName eq '" + odata(address) + "' or " + smtp));
      boolean exists = false;
      if (users != null) for (JsonNode user : users.path("value")) exists |= user.path("accountEnabled").asBoolean(true);
      if (!exists) {
        JsonNode groups = advancedQuery(token, "/groups?$count=true&$select=id&$filter="
            + encode("mail eq '" + odata(address) + "' or " + smtp));
        if (groups == null) return java.util.Optional.empty();
        exists = groups.path("value").size() > 0;
      }
      mailboxes.put(address, new CachedLookup(exists, java.time.Instant.now().plus(java.time.Duration.ofHours(1))));
      return java.util.Optional.of(exists);
    } catch (Exception unavailable) {
      return java.util.Optional.empty();
    }
  }

  /** proxyAddresses filters need Graph's advanced query mode. Null when Graph refuses (e.g. no group permission). */
  private JsonNode advancedQuery(String token, String path) {
    try {
      return client.get().uri(URI.create(GRAPH + path))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
          .header("ConsistencyLevel", "eventual")
          .retrieve().body(JsonNode.class);
    } catch (RestClientResponseException refused) {
      return null;
    }
  }

  private String token() {
    String form = "client_id=" + encode(clientId) + "&client_secret=" + encode(clientSecret)
        + "&scope=" + encode("https://graph.microsoft.com/.default") + "&grant_type=client_credentials";
    JsonNode response = client.post().uri("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", tenant)
        .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().body(JsonNode.class);
    String token = response == null ? "" : response.path("access_token").asText();
    if (token.isBlank()) throw new IllegalStateException("Microsoft Entra did not return a directory access token.");
    return token;
  }

  private String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20"); }
  private String odata(String value) { return value.replace("'", "''"); }
}
