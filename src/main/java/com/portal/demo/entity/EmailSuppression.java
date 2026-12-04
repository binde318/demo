package com.portal.demo.entity;
import jakarta.persistence.*;

/** An address the mail server has rejected; new emails to it are not attempted. */
@Entity @Table(name="memo_email_suppression") public class EmailSuppression { @Id @Column(length=320) private String email; @Column(length=1000) private String reason; @Column(nullable=false) private Instant createdAt=Instant.now(); protected EmailSuppression(){} public EmailSuppression(String email,String reason){this.email=email;this.reason=reason==null||reason.length()<=1000?reason:reason.substring(0,1000);} public String getEmail(){return email;} public String getReason(){return reason;} public Instant getCreatedAt(){return createdAt;} }
