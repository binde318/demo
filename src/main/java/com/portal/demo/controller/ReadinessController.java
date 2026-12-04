package com.portal.demo.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;

/** Safe, unauthenticated dependency signal used by the portal before submission. */
@RestController
public class ReadinessController {
  private final DataSource dataSource;
  private final String issuer, tenant, clientId, clientSecret, driveId;
  private final boolean sharePointEnabled;
  private final RestClient client = RestClient.create();
  private final ObjectMapper json = new ObjectMapper();

  public ReadinessController(
      DataSource dataSource,
      @Value("${spring.security.oauth2.resourceserver.jwt.issuer-uri:}") String issuer,
      @Value("${sharepoint.enabled:false}") boolean sharePointEnabled,
      @Value("${app.sharepoint.tenant-id:}") String tenant,
      @Value("${app.sharepoint.client-id:}") String clientId,
      @Value("${app.sharepoint.client-secret:}") String clientSecret,
      @Value("${app.sharepoint.drive-id:}") String driveId) {
    this.dataSource = dataSource;
    this.issuer = issuer;
    this.sharePointEnabled = sharePointEnabled;
    this.tenant = tenant;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.driveId = driveId;
  }

  @GetMapping("/api/readiness")
  public ResponseEntity<Map<String,Object>> readiness(@RequestParam(defaultValue = "false") boolean requireSharePoint) {
    Map<String,Object> dependencies = new LinkedHashMap<>();
    Map<String,Object> database = checkDatabase();
    Map<String,Object> authentication = checkIssuer();
    Map<String,Object> sharePoint = checkSharePoint();
    dependencies.put("database", database);
    dependencies.put("authentication", authentication);
    dependencies.put("sharePoint", sharePoint);
    boolean ready = available(database) && (!requireSharePoint || available(sharePoint));
    return ResponseEntity.status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE)
        .body(Map.of("ready", ready, "dependencies", dependencies));
  }

  private boolean available(Map<String,Object> status) { return Boolean.TRUE.equals(status.get("available")); }
  private Map<String,Object> checkDatabase() {
    try (var connection = dataSource.getConnection()) {
      if (connection.isValid(3)) return status(true, "Database is reachable.");
      return status(false, "Database is unavailable on this network.");
    }
    catch (Exception e) { return status(false, "Database is unavailable on this network."); }
  }
  private Map<String,Object> checkIssuer() {
    if (issuer == null || issuer.isBlank()) return status(false, "Authentication issuer is not configured.");
    try {
      URI uri = URI.create(issuer);
      InetAddress.getByName(uri.getHost());
      client.get().uri(issuer + "/.well-known/openid-configuration").retrieve().toBodilessEntity();
      return status(true, "Microsoft Entra is reachable.");
    } catch (Exception e) { return status(false, "Microsoft Entra is unreachable; existing cached token validation may still work."); }
  }
  private Map<String,Object> checkSharePoint() {
    if (!sharePointEnabled) return status(true, "SharePoint upload is disabled for this environment.");
    if (tenant.isBlank() || clientId.isBlank() || clientSecret.isBlank() || driveId.isBlank())
      return status(false, "SharePoint credentials or drive configuration is missing.");
    try {
      String token = graphToken();
      client.get().uri("https://graph.microsoft.com/v1.0/drives/{drive}/root", driveId)
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).retrieve().toBodilessEntity();
      return status(true, "SharePoint document library is reachable and application access is authorized.");
    } catch (Exception e) {
      return status(false, "SharePoint access was denied or could not be verified. Ask the Entra application owner to grant this app access to the configured document library.");
    }
  }
  private String graphToken() throws Exception {
    String payload = "client_id=" + encode(clientId) + "&client_secret=" + encode(clientSecret)
        + "&scope=" + encode("https://graph.microsoft.com/.default") + "&grant_type=client_credentials";
    String raw = client.post().uri("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", tenant)
        .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(payload).retrieve().body(String.class);
    JsonNode body = json.readTree(raw);
    String token = body.path("access_token").asText();
    if (token.isBlank()) throw new IllegalStateException("No Graph token returned");
    return token;
  }
  private String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20"); }
  private Map<String,Object> status(boolean available, String message) { return Map.of("available", available, "message", message); }
}
