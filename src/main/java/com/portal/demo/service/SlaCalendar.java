package com.portal.demo.service;

import com.novabank.memo.entity.SlaPolicy;
import com.novabank.memo.repository.SlaPolicyRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

/** Calculates SLA deadlines using consecutive calendar days. */
@Component
public class SlaCalendar {
  private final int configuredDays;
  private final SlaPolicyRepository policy;

  @Autowired
  public SlaCalendar(@Value("${app.sla.days:5}") int days, SlaPolicyRepository policy) {
    this.configuredDays = Math.max(1, days);
    this.policy = policy;
  }

  /** Kept for focused unit tests that do not exercise persisted policy updates. */
  public SlaCalendar(int days) {
    this.configuredDays = Math.max(1, days);
    this.policy = null;
  }

  public int getDays() {
    return policy == null ? configuredDays
        : policy.findById(1L).map(SlaPolicy::getDefaultDays).orElse(configuredDays);
  }

  public int updateDays(int days) {
    if (policy == null) throw new IllegalStateException("SLA policy persistence is unavailable");
    int safeDays = Math.max(1, days);
    SlaPolicy configured = policy.findById(1L).orElseGet(() -> new SlaPolicy(safeDays));
    configured.setDefaultDays(safeDays);
    return policy.save(configured).getDefaultDays();
  }

  public Instant dueFrom(Instant start) {
    return dueFrom(start, getDays());
  }

  public Instant dueFrom(Instant start, int days) {
    LocalDate dueDate = start.atZone(ZoneOffset.UTC).toLocalDate().plusDays(Math.max(1, days));
    return dueDate.plusDays(1).atStartOfDay(ZoneOffset.UTC).minusNanos(1).toInstant();
  }
}
