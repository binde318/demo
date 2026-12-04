package com.portal.demo.service;

import com.novabank.memo.entity.EmailSuppression;
import com.novabank.memo.entity.Memo;
import com.novabank.memo.entity.NotificationDelivery;
import com.novabank.memo.entity.RouteStep;
import com.novabank.memo.enums.RouteStepStatus;
import com.novabank.memo.repository.CommitteeRepository;
import com.novabank.memo.repository.EmailSuppressionRepository;
import com.novabank.memo.repository.NotificationDeliveryRepository;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.UriUtils;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class NotificationService {
  private static final DateTimeFormatter DATE_FORMAT =
      DateTimeFormatter.ofPattern("d MMM uuuu, HH:mm z").withZone(ZoneId.systemDefault());

  private final JavaMailSender mail;
  private final boolean enabled;
  private final String from;
  private final String fromName;
  private final String portalUrl;
  private final NotificationDeliveryRepository deliveries;
  private final CommitteeRepository committees;
  private final int maxAttempts;
  private final EmailSuppressionRepository suppressions;
  private final AzureDirectoryService directory;
  private final Set<String> directoryCheckDomains;
  private final int retentionDays;

  public NotificationService(
      ObjectProvider<JavaMailSender> provider,
      NotificationDeliveryRepository deliveries,
      CommitteeRepository committees,
      EmailSuppressionRepository suppressions,
      ObjectProvider<AzureDirectoryService> directory,
      @Value("${app.notifications.enabled:false}") boolean enabled,
      @Value("${app.notifications.from}") String from,
      @Value("${app.notifications.from-name:NOVA Memo Portal}") String fromName,
      @Value("${app.notifications.portal-url}") String portalUrl,
      @Value("${app.notifications.max-attempts:8}") int maxAttempts,
      @Value("${app.notifications.directory-check-domains:}") String directoryCheckDomains,
      @Value("${app.notifications.retention-days:90}") int retentionDays) {
    this.retentionDays = retentionDays;
    this.suppressions = suppressions;
    this.directory = directory.getIfAvailable();
    this.directoryCheckDomains = Arrays.stream(directoryCheckDomains.split(","))
        .map(domain -> domain.trim().toLowerCase(Locale.ROOT)).filter(domain -> !domain.isEmpty())
        .collect(Collectors.toSet());
    this.mail = provider.getIfAvailable();
    this.maxAttempts = Math.max(1, maxAttempts);
    this.deliveries = deliveries;
    this.committees = committees;
    this.enabled = enabled;
    this.from = from;
    this.fromName = fromName;
    this.portalUrl = portalUrl.replaceAll("/+$", "");
  }

  public void notifyCommittee(Memo memo, String committeeName, String event, String detail) {
    committees
        .findByNameIgnoreCase(committeeName)
        .ifPresent(
            committee ->
                committee
                    .getMembers()
                    .forEach(
                        member ->
                            queue(
                                memo,
                                member.getEmail(),
                                MemoEmailType.COMMITTEE_ACTION,
                                event,
                                detail,
                                committee.getName())));
  }

  public void notifyReminder(Memo memo, String recipients, String detail) {
    if (recipients == null || recipients.isBlank()) return;
    for (String recipient : recipients.split(",")) {
      queue(memo, recipient, MemoEmailType.REMINDER, "Reminder", detail, activeCommittee(memo));
    }
  }

  public void notifyOwner(Memo memo, String event, String detail) {
    String normalized = event == null ? "" : event.toLowerCase(Locale.ROOT);
    if (memo.isHideWorkflowFromOwner() && !normalized.contains("final memo")) return;
    queue(memo, memo.getOwnerEmail(), typeForOwnerEvent(event), event, detail, activeCommittee(memo));
  }

  @Transactional
  public void deliverQueued() {
    if (!enabled || mail == null) return;
    // A shared database can be polled by more than one portal instance. Reclaim work
    // left behind by a stopped instance, then atomically claim each new delivery before
    // it reaches SMTP so only one instance sends it. Only due deliveries are fetched, so
    // failed ones waiting for their retry time can never crowd out new emails.
    deliveries.releaseExpiredClaims(Instant.now().minus(Duration.ofMinutes(5)));
    deliveries.findDue(Instant.now(), PageRequest.of(0, 100))
        .stream()
        .filter(delivery -> deliveries.claimPending(delivery.getId(), Instant.now()) == 1)
        .forEach(this::deliver);
  }

  private void queue(
      Memo memo,
      String recipient,
      MemoEmailType type,
      String event,
      String detail,
      String committeeName) {
    if (recipient == null || recipient.isBlank()) return;
    RenderedEmail email = render(memo, type, event, detail, committeeName);
    NotificationDelivery delivery =
        new NotificationDelivery(memo, recipient.trim(), email.subject(), email.html());
    // Keep the record even when it cannot be sent, so Secretariat can see who missed out.
    String problem = addressProblem(delivery.getRecipient());
    if (problem != null) delivery.undeliverable(problem, false);
    deliveries.save(delivery);
  }

  /**
   * Queues a copy of an earlier email. Secretariat choosing an address is an explicit decision,
   * so it is taken off the do-not-send list (for example after the mailbox was fixed).
   */
  @Transactional
  public NotificationDelivery resend(NotificationDelivery original, String recipient) {
    String address = recipient.trim();
    suppressions.deleteById(normalise(address));
    NotificationDelivery copy =
        new NotificationDelivery(original.getMemo(), address, original.getSubject(), original.getBody());
    String problem = addressProblem(address);
    if (problem != null) throw new IllegalArgumentException(problem);
    return deliveries.save(copy);
  }

  /** Why an address must not be attempted, or null when it may be. */
  private String addressProblem(String address) {
    try {
      new InternetAddress(address, true).validate();
      if (!address.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw new AddressException("Missing domain", address);
    } catch (AddressException invalid) {
      return "Not a valid email address.";
    }
    return suppressions.findById(normalise(address))
        .map(entry -> "On the do-not-send list since " + DATE_FORMAT.format(entry.getCreatedAt())
            + " because the mail server rejected it: " + entry.getReason())
        .orElse(null);
  }

  /** Internal addresses with no active mailbox or group in Entra will be rejected anyway. */
  private boolean unknownToDirectory(String address) {
    if (directory == null) return false;
    String domain = address.substring(address.lastIndexOf('@') + 1).toLowerCase(Locale.ROOT);
    return directoryCheckDomains.contains(domain) && directory.mailboxExists(address).map(exists -> !exists).orElse(false);
  }

  private void suppress(String address, String reason) {
    String key = normalise(address);
    if (!suppressions.existsById(key)) suppressions.save(new EmailSuppression(key, reason));
  }

  static String normalise(String address) {
    return address.trim().toLowerCase(Locale.ROOT);
  }

  private void deliver(NotificationDelivery delivery) {
    if (!enabled || mail == null) return;
    // Re-checked at send time: the address may have been rejected since this was queued.
    String problem = addressProblem(delivery.getRecipient());
    if (problem == null && unknownToDirectory(delivery.getRecipient()))
      problem = "No active mailbox or group uses this address in Microsoft Entra.";
    if (problem != null) {
      delivery.undeliverable(problem, false);
      deliveries.save(delivery);
      return;
    }
    try {
      MimeMessage message = mail.createMimeMessage();
      MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
      helper.setFrom(new InternetAddress(from, fromName, StandardCharsets.UTF_8.name()));
      helper.setTo(delivery.getRecipient());
      helper.setSubject(delivery.getSubject());
      helper.setText(plainText(delivery.getBody()), delivery.getBody());
      mail.send(message);
      delivery.sent();
    } catch (Exception exception) {
      String reason = MailFailures.describe(exception);
      if (MailFailures.isPermanent(exception)) {
        delivery.undeliverable(reason, true);
        suppress(delivery.getRecipient(), reason);
      }
      else if (delivery.getAttempts() + 1 >= maxAttempts) delivery.abandoned(reason);
      else delivery.failed(reason, Instant.now().plus(retryDelay(delivery.getAttempts() + 1)));
    }
    deliveries.save(delivery);
  }

  /**
   * Deletes sent and given-up deliveries older than the retention period; each one stores a
   * full email body. Waiting and failed-but-retrying deliveries are kept. The do-not-send list
   * and the memo audit trail are not affected. A retention of 0 or less keeps everything.
   */
  @Transactional
  public int purgeFinished() {
    if (retentionDays <= 0) return 0;
    return deliveries.deleteFinishedBefore(Instant.now().minus(Duration.ofDays(retentionDays)));
  }

  /** 5 min, 15 min, 45 min, 2 h 15 min, then every 6 h: about a day over eight attempts. */
  static Duration retryDelay(int failedAttempts) {
    long minutes = 5;
    for (int attempt = 1; attempt < failedAttempts && minutes < 360; attempt++) minutes *= 3;
    return Duration.ofMinutes(Math.min(minutes, 360));
  }

  private RenderedEmail render(
      Memo memo, MemoEmailType type, String event, String detail, String committeeName) {
    String subject =
        "[NOVA Memo Portal] "
            + (type.requiresAction() ? "Action required: " : "Update: ")
            + type.subject(memo.getReference());
    String url =
        portalUrl
            + "/memos/"
            + UriUtils.encodePathSegment(memo.getReference(), StandardCharsets.UTF_8);
    String dueAt = memo.getDueAt() == null ? "Not specified" : DATE_FORMAT.format(memo.getDueAt());
    String html =
        "<!doctype html><html><body style=\"margin:0;background:#f5f7fa;font-family:Arial,Helvetica,sans-serif;color:#172033\">"
            + "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\"><tr><td align=\"center\" style=\"padding:24px 12px\">"
            + "<table role=\"presentation\" width=\"600\" cellspacing=\"0\" cellpadding=\"0\" style=\"max-width:600px;background:#fff;border-radius:8px;overflow:hidden\">"
            + "<tr><td style=\"padding:20px 28px;background:#00b0f0;color:#fff;font-size:18px;font-weight:bold\">NOVA Memo Portal</td></tr>"
            + "<tr><td style=\"padding:28px\"><p style=\"margin:0 0 12px;font-size:18px;font-weight:bold\">"
            + escape(event)
            + "</p><p style=\"margin:0 0 18px;line-height:1.5\">"
            + escape(type.message())
            + "</p>"
            + details(memo, committeeName, dueAt, detail)
            + "<p style=\"margin:24px 0 8px;font-weight:bold\">Next action</p><p style=\"margin:0 0 22px;line-height:1.5\">"
            + escape(type.action())
            + "</p><a href=\""
            + escapeAttribute(url)
            + "\" style=\"display:inline-block;background:#00b0f0;color:#fff;padding:12px 20px;border-radius:4px;text-decoration:none;font-weight:bold\">"
            + escape(type.actionLabel())
            + "</a></td></tr>"
            + "<tr><td style=\"padding:16px 28px;background:#f5f7fa;color:#5d6878;font-size:12px;line-height:1.4\">"
            + "This is an automated notification from the NOVA Memo Portal. Do not reply to this email.</td></tr>"
            + "</table></td></tr></table></body></html>";
    return new RenderedEmail(subject, html);
  }

  private String details(Memo memo, String committeeName, String dueAt, String detail) {
    return "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" style=\"border-collapse:collapse;font-size:14px\">"
        + row("Reference", memo.getReference())
        + row("Title", memo.getTitle())
        + row("Owner", memo.getOwnerName())
        + row("Current status", friendly(memo.getStatus().name()))
        + (committeeName == null || committeeName.isBlank() ? "" : row("Committee", committeeName))
        + row("Due date", dueAt)
        + (detail == null || detail.isBlank() ? "" : row("Details", detail))
        + "</table>";
  }

  private String row(String label, String value) {
    return "<tr><td style=\"padding:8px;border-bottom:1px solid #dde3ea;font-weight:bold;width:35%\">"
        + escape(label)
        + "</td><td style=\"padding:8px;border-bottom:1px solid #dde3ea\">"
        + escape(value)
        + "</td></tr>";
  }

  private MemoEmailType typeForOwnerEvent(String event) {
    String normalized = event == null ? "" : event.toLowerCase(Locale.ROOT);
    if (normalized.contains("returned")) return MemoEmailType.RETURNED;
    if (normalized.contains("final memo") || normalized.contains("approved") || normalized.contains("declined") || normalized.contains("advisory")) return MemoEmailType.FINAL_OUTCOME;
    if (normalized.contains("board")) return MemoEmailType.BOARD_REVIEW;
    return MemoEmailType.OWNER_UPDATE;
  }

  private String activeCommittee(Memo memo) {
    return memo.getRouteSteps().stream()
        .filter(step -> step.getStatus() == RouteStepStatus.ACTIVE)
        .map(RouteStep::getTargetName)
        .findFirst()
        .orElse(null);
  }

  private String plainText(String html) {
    return html.replaceAll("(?is)<style.*?</style>", " ")
        .replaceAll("(?i)<br\\s*/?>", "\n")
        .replaceAll("(?i)</(p|tr|td|h[1-6])>", "\n")
        .replaceAll("<[^>]+>", "")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replaceAll("[ \\t]+\\n", "\n")
        .replaceAll("\\n{3,}", "\n\n")
        .trim();
  }

  private String friendly(String value) {
    return value.toLowerCase(Locale.ROOT).replace('_', ' ');
  }

  private String escape(String value) {
    if (value == null) return "";
    return value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;");
  }

  private String escapeAttribute(String value) {
    return escape(value).replace("'", "&#39;");
  }

  private record RenderedEmail(String subject, String html) {}

  private enum MemoEmailType {
    OWNER_UPDATE("Memo status updated", "Open the memo to review its current status and next steps.", "Open memo", false),
    COMMITTEE_ACTION("review memo", "Review the memo before the due date", "Review memo", true),
    REMINDER("action due for memo", "Review the memo and complete the outstanding action before the due date.", "Open memo", true),
    RETURNED("memo returned for update", "Review the comments, update the memo, and resubmit it to the Secretariat.", "Update memo", true),
    BOARD_REVIEW("memo awaiting Board decision", "Track the Board decision and provide any requested information promptly.", "Open memo", false),
    FINAL_OUTCOME("memo decision recorded", "Review the recorded decision and any accompanying comments.", "Open memo", false);

    private final String subjectAction;
    private final String action;
    private final String actionLabel;
    private final boolean requiresAction;

    MemoEmailType(String subjectAction, String action, String actionLabel, boolean requiresAction) {
      this.subjectAction = subjectAction;
      this.action = action;
      this.actionLabel = actionLabel;
      this.requiresAction = requiresAction;
    }

    String subject(String reference) { return subjectAction + " " + reference; }
    String action() { return action; }
    String actionLabel() { return actionLabel; }
    String message() { return requiresAction ? "This memo requires your attention." : "There is an update on this memo."; }
    boolean requiresAction() { return requiresAction; }
  }
}
