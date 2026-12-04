package com.portal.demo.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;

/** Microsoft Graph adapter enabled only for SharePoint deployments. */
@Service
@ConditionalOnProperty(name = "app.documents.provider", havingValue = "sharepoint")
public class SharePointDocumentStorage implements DocumentStorage {
  private static final String GRAPH = "https://graph.microsoft.com/v1.0";
  private final RestClient client;
  private final RestClient downloads;
  private final ObjectMapper json = new ObjectMapper();
  private final String tenant, clientId, clientSecret, driveId, folder;
  private final Map<String, String> folderIds = new ConcurrentHashMap<>();
  private volatile String accessToken;
  private volatile Instant accessTokenExpiresAt = Instant.EPOCH;

  @Autowired
  public SharePointDocumentStorage(
      @Value("${app.sharepoint.tenant-id}") String tenant,
      @Value("${app.sharepoint.client-id}") String clientId,
      @Value("${app.sharepoint.client-secret}") String clientSecret,
      @Value("${app.sharepoint.drive-id}") String driveId,
      @Value("${app.sharepoint.folder:Memo Portal}") String folder) {
    this(transport(HttpClient.Redirect.NEVER), transport(HttpClient.Redirect.NORMAL),
        tenant, clientId, clientSecret, driveId, folder);
  }

  SharePointDocumentStorage(RestClient client, RestClient downloads, String tenant,
      String clientId, String clientSecret, String driveId, String folder) {
    this.client = client; this.downloads = downloads;
    this.tenant = tenant; this.clientId = clientId; this.clientSecret = clientSecret;
    this.driveId = driveId; this.folder = folder;
  }

  private static RestClient transport(HttpClient.Redirect redirects) {
    var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
        .followRedirects(redirects).connectTimeout(java.time.Duration.ofSeconds(20)).build());
    factory.setReadTimeout(java.time.Duration.ofSeconds(60));
    return RestClient.builder().requestFactory(factory).build();
  }

  @Override public String store(String reference, String fileName, InputStream data) throws IOException {
    String safeName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
    // A distinct item keeps each controlled version immutable in SharePoint.
    String storedName = UUID.randomUUID() + "-" + safeName;
    try {
      String folderId = ensureFolderPath(folder + "/" + reference);
      JsonNode item = client.put()
          .uri(graphUri("/drives/" + segment(driveId) + "/items/" + segment(folderId) + ":/" + segment(storedName) + ":/content"))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token()).contentType(MediaType.APPLICATION_PDF)
          .body(data.readAllBytes()).retrieve().body(JsonNode.class);
      if (item == null || item.path("id").isMissingNode()) throw new IOException("SharePoint upload did not return an item id.");
      return item.path("id").asText();
    } catch (RestClientResponseException error) { throw graphFailure("upload the PDF", error); }
  }

  @Override public StoredFile open(String key) throws IOException {
    try {
      ResponseEntity<byte[]> response = client.get().uri(graphUri("/drives/" + segment(driveId) + "/items/" + segment(key) + "/content"))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token()).retrieve().toEntity(byte[].class);
      byte[] bytes = response.getBody();
      if (response.getStatusCode().is3xxRedirection()) {
        URI location = response.getHeaders().getLocation();
        if (location == null || !"https".equalsIgnoreCase(location.getScheme())
            || location.getHost() == null || location.getUserInfo() != null)
          throw new IOException("SharePoint did not provide a valid secure document download location.");
        // Graph /content normally returns 302 to a short-lived, preauthenticated URL.
        // Fetch it separately: never forward the Graph bearer token to the file host.
        bytes = downloads.get().uri(location).retrieve().body(byte[].class);
      }
      if (bytes == null || bytes.length == 0)
        throw new IOException("SharePoint returned an empty document. Please retry or contact support.");
      return new StoredFile(new ByteArrayInputStream(bytes), bytes.length);
    } catch (RestClientResponseException error) { throw graphFailure("retrieve the document", error); }
  }

  private String ensureFolderPath(String path) throws IOException {
    String cached = folderIds.get(path);
    if (cached != null) return cached;
    String parentId = null; // null represents the drive root.
    for (String part : path.split("/")) if (!part.isBlank()) parentId = findOrCreateFolder(parentId, part);
    if (parentId == null) throw new IOException("SharePoint storage folder is not configured.");
    folderIds.put(path, parentId);
    return parentId;
  }

  private String findOrCreateFolder(String parentId, String name) throws IOException {
    JsonNode existing = findFolder(parentId, name);
    if (existing != null) return existing.path("id").asText();
    try {
      JsonNode created = client.post().uri(childrenUri(parentId))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token()).contentType(MediaType.APPLICATION_JSON)
          .body(Map.of("name", name, "folder", Map.of(), "@microsoft.graph.conflictBehavior", "fail"))
          .retrieve().body(JsonNode.class);
      if (created == null || created.path("id").isMissingNode()) throw new IOException("SharePoint did not return an id for folder '" + name + "'.");
      return created.path("id").asText();
    } catch (RestClientResponseException error) {
      // Another concurrent upload may have created this folder first.
      if (error.getStatusCode().value() == 409) {
        JsonNode concurrent = findFolder(parentId, name);
        if (concurrent != null) return concurrent.path("id").asText();
      }
      throw graphFailure("create the SharePoint folder", error);
    }
  }

  private JsonNode findFolder(String parentId, String name) throws IOException {
    try {
      JsonNode response = client.get().uri(childrenUri(parentId))
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token()).retrieve().body(JsonNode.class);
      if (response == null || !response.path("value").isArray()) return null;
      for (JsonNode child : response.path("value"))
        if (name.equals(child.path("name").asText()) && child.has("folder")) return child;
      return null;
    } catch (RestClientResponseException error) { throw graphFailure("read the SharePoint folder", error); }
  }

  private URI childrenUri(String parentId) {
    String path = parentId == null ? "/drives/" + segment(driveId) + "/root/children"
        : "/drives/" + segment(driveId) + "/items/" + segment(parentId) + "/children";
    return graphUri(path);
  }

  private synchronized String token() throws IOException {
    // Graph client-credentials tokens normally last one hour. Retain a conservative
    // five-minute margin so uploads do not repeatedly add a token round trip.
    if (accessToken != null && Instant.now().isBefore(accessTokenExpiresAt)) return accessToken;
    String raw = client.post().uri("https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", tenant)
        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
        .body("client_id=" + encode(clientId) + "&client_secret=" + encode(clientSecret) + "&scope=" + encode("https://graph.microsoft.com/.default") + "&grant_type=client_credentials")
        .retrieve().body(String.class);
    try {
      String receivedToken = json.readTree(raw).path("access_token").asText();
      if (receivedToken.isBlank()) throw new IOException("Microsoft Graph token response did not contain an access token.");
      accessToken = receivedToken;
      accessTokenExpiresAt = Instant.now().plusSeconds(3000);
      return accessToken;
    } catch (IOException error) { throw error; }
      catch (Exception error) { throw new IOException("Unable to obtain a Microsoft Graph token.", error); }
  }

  private IOException graphFailure(String action, RestClientResponseException error) {
    String detail = "";
    try { detail = json.readTree(error.getResponseBodyAsString()).path("error").path("message").asText(); }
    catch (Exception ignored) { }
    return new IOException("SharePoint could not " + action + " (HTTP " + error.getStatusCode().value() + ")" + (detail.isBlank() ? "" : ": " + detail), error);
  }
  private URI graphUri(String path) { return URI.create(GRAPH + path); }
  private String segment(String value) { return encode(value); }
  private String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20"); }
}
