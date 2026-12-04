package com.portal.demo.service;

import jakarta.mail.Address;
import jakarta.mail.MessagingException;
import jakarta.mail.SendFailedException;
import jakarta.mail.internet.AddressException;
import org.springframework.mail.MailParseException;
import org.springframework.mail.MailSendException;

import java.util.HashSet;
import java.util.Set;

/** Tells permanent recipient failures (never retry) apart from temporary ones (retry later). */
final class MailFailures {
  private MailFailures() {}

  /**
   * The SMTP server rejects a bad recipient with a 5xx reply (for example
   * {@code 501 5.1.3 Invalid address} or {@code 550 5.1.1 User unknown}); JavaMail reports those
   * as invalid addresses. 4xx replies are reported as valid-but-unsent and stay retryable, as do
   * connection and authentication problems.
   */
  static boolean isPermanent(Throwable failure) {
    Set<Throwable> seen = new HashSet<>();
    return isPermanent(failure, seen);
  }

  private static boolean isPermanent(Throwable failure, Set<Throwable> seen) {
    if (failure == null || !seen.add(failure)) return false;
    if (failure instanceof AddressException || failure instanceof MailParseException) return true;
    if (failure instanceof SendFailedException sendFailed) {
      Address[] invalid = sendFailed.getInvalidAddresses();
      if (invalid != null && invalid.length > 0) return true;
    }
    if (failure instanceof MailSendException mailSend) {
      for (Exception nested : mailSend.getFailedMessages().values())
        if (isPermanent(nested, seen)) return true;
    }
    if (failure instanceof MessagingException messaging && isPermanent(messaging.getNextException(), seen))
      return true;
    return isPermanent(failure.getCause(), seen);
  }

  /** The most specific message in the chain, which usually carries the SMTP reply. */
  static String describe(Throwable failure) {
    Throwable deepest = failure;
    Set<Throwable> seen = new HashSet<>();
    for (Throwable current = failure; current != null && seen.add(current); ) {
      if (current.getMessage() != null) deepest = current;
      Throwable next = current instanceof MessagingException messaging && messaging.getNextException() != null
          ? messaging.getNextException()
          : current.getCause();
      if (next == null && current instanceof MailSendException mailSend && !mailSend.getFailedMessages().isEmpty())
        next = mailSend.getFailedMessages().values().iterator().next();
      current = next;
    }
    String message = deepest.getMessage();
    return message == null ? deepest.getClass().getSimpleName() : message.trim();
  }
}
