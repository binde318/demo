package com.portal.demo.service;

import com.novabank.memo.entity.Memo;
import com.novabank.memo.entity.ReminderPolicy;
import com.novabank.memo.entity.RouteStep;
import com.novabank.memo.enums.MemoStatus;
import com.novabank.memo.enums.RouteStepStatus;
import com.novabank.memo.repository.MemoRepository;
import com.novabank.memo.repository.ReminderPolicyRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

@Service
public class ReminderService {
  private final MemoRepository memos;
  private final ReminderPolicyRepository policies;
  private final NotificationService notifications;

  public ReminderService(MemoRepository memos, ReminderPolicyRepository policies, NotificationService notifications) {
    this.memos = memos;
    this.policies = policies;
    this.notifications = notifications;
  }

  @Transactional
  public void processDueReminders() {
    Instant now = Instant.now();
    List<ReminderPolicy> enabledPolicies = policies.findByEnabledTrue();

    for (Memo memo : memos.findReminderCandidates(List.of(MemoStatus.PENDING_ROUTE_STEP, MemoStatus.DEFERRED))) {
      for (RouteStep step : memo.getRouteSteps()) {
        if (step.getStatus() != RouteStepStatus.ACTIVE || step.getActionDueAt() == null) continue;

        for (ReminderPolicy policy : enabledPolicies) {
          if (!reminderIsDue(memo, step, policy, now)) continue;
          String detail = "Pending with " + step.getTargetName() + ". Due " + step.getActionDueAt();
          if (policy.getStepType() == com.novabank.memo.enums.RouteStepType.COMMITTEE
              && policy.getRecipients().isBlank()) {
            notifications.notifyCommittee(memo, step.getTargetName(), "Reminder", detail);
          } else {
            notifications.notifyReminder(memo, policy.getRecipients(), detail);
          }
          step.markReminded();
        }
      }
    }
  }

  private boolean reminderIsDue(Memo memo, RouteStep step, ReminderPolicy policy, Instant now) {
    return policy.getStepType() == step.getType()
        && Duration.between(memo.getStageStartedAt(), now).toHours() >= policy.getThresholdHours()
        && (step.getLastReminderAt() == null
            || Duration.between(step.getLastReminderAt(), now).toHours() >= policy.getRepeatHours());
  }
}
