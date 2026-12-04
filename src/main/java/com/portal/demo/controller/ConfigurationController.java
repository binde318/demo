package com.portal.demo.controller;

import com.novabank.memo.dto.*;
import com.novabank.memo.entity.ReminderPolicy;
import com.novabank.memo.repository.ReminderPolicyRepository;
import com.novabank.memo.service.AzureDirectoryService;
import com.novabank.memo.service.CommitteeService;
import com.novabank.memo.service.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/config")
public class ConfigurationController {
  private final ReminderPolicyRepository policies;
  private final CommitteeService committees;
  private final AzureDirectoryService directory;
  private final CurrentUser user;
  private final com.novabank.memo.service.SlaCalendar sla;

  public ConfigurationController(ReminderPolicyRepository policies,
      CommitteeService committees, AzureDirectoryService directory, CurrentUser user,
      com.novabank.memo.service.SlaCalendar sla) {
    this.policies = policies;
    this.committees = committees;
    this.directory = directory;
    this.user = user;
    this.sla = sla;
  }

  @GetMapping("/reminders")
  public List<ReminderPolicy> reminders() {
    permitted();
    return policies.findAll();
  }

  @PostMapping("/reminders")
  @ResponseStatus(HttpStatus.CREATED)
  public ReminderPolicy create(@Valid @RequestBody ReminderPolicyRequest request) {
    permitted();
    validateReminderRecipients(request);
    ReminderPolicy policy = new ReminderPolicy(
        request.stepType(), request.thresholdHours(), request.repeatHours(), request.recipients());
    policy.update(request.stepType(), request.thresholdHours(), request.repeatHours(),
        request.recipients(), request.enabled());
    return policies.save(policy);
  }

  @PutMapping("/reminders/{id}")
  public ReminderPolicy update(@PathVariable UUID id, @Valid @RequestBody ReminderPolicyRequest request) {
    permitted();
    validateReminderRecipients(request);
    ReminderPolicy policy = policies.findById(id)
        .orElseThrow(() -> new IllegalArgumentException("Reminder policy not found"));
    policy.update(request.stepType(), request.thresholdHours(), request.repeatHours(),
        request.recipients(), request.enabled());
    return policies.save(policy);
  }

  @DeleteMapping("/reminders/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@PathVariable UUID id) {
    permitted();
    if (!policies.existsById(id)) throw new IllegalArgumentException("Reminder policy not found");
    policies.deleteById(id);
  }

  private void validateReminderRecipients(ReminderPolicyRequest request) {
    if (request.stepType() != com.novabank.memo.enums.RouteStepType.COMMITTEE)
      throw new IllegalArgumentException("Reminder policies are only supported for committee and Board routes");
  }

  @GetMapping("/sla-policy")
  public SlaPolicyResponse slaPolicy() {
    permitted();
    return new SlaPolicyResponse(sla.getDays());
  }

  @PutMapping("/sla-policy")
  public SlaPolicyResponse updateSlaPolicy(@Valid @RequestBody SlaPolicyRequest request) {
    permitted();
    return new SlaPolicyResponse(sla.updateDays(request.defaultDays()));
  }

  @GetMapping("/committees")
  public List<CommitteeResponse> committees() {
    permitted();
    return committees.list();
  }

  @GetMapping("/route-options")
  public List<com.novabank.memo.repository.CommitteeRepository.RouteOption> routeOptions() {
    return committees.routeOptions();
  }

  @GetMapping("/directory-units")
  public List<String> directoryUnits() {
    return directory.departments();
  }

  @GetMapping("/directory-users")
  public List<DirectoryUserResponse> directoryUsers(@RequestParam String q) {
    return directory.search(q);
  }

  @PostMapping("/committees")
  @ResponseStatus(HttpStatus.CREATED)
  public CommitteeResponse createCommittee(@Valid @RequestBody CommitteeRequest request) {
    permitted();
    return committees.create(request);
  }

  @PutMapping("/committees/{id}")
  public CommitteeResponse updateCommittee(@PathVariable UUID id,
      @Valid @RequestBody CommitteeRequest request) {
    permitted();
    return committees.update(id, request);
  }

  private void permitted() {
    if (!user.hasRole("MEMO_SECRETARIAT")) {
      throw new SecurityException("Secretariat access required");
    }
  }
}
