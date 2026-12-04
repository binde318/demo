package com.portal.demo.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The single, Secretariat-managed portal SLA policy. */
@Entity
@Table(name = "memo_sla_policy")
public class SlaPolicy {
  @Id private Long id;
  @Column(name = "default_sla_days", nullable = false) private int defaultDays;

  protected SlaPolicy() { }
  public SlaPolicy(int defaultDays) { this.id = 1L; this.defaultDays = defaultDays; }
  public int getDefaultDays() { return defaultDays; }
  public void setDefaultDays(int value) { defaultDays = value; }
}
