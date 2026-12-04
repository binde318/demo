package com.portal.demo.service;

import com.novabank.memo.dto.CommitteeRequest;
import com.novabank.memo.dto.CommitteeResponse;
import com.novabank.memo.entity.Committee;
import com.novabank.memo.entity.CommitteeMember;
import com.novabank.memo.enums.GroupType;
import com.novabank.memo.repository.CommitteeRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
public class CommitteeService {
  private final CommitteeRepository committees;

  public CommitteeService(CommitteeRepository committees) {
    this.committees = committees;
  }

  @Transactional(readOnly = true)
  public List<CommitteeResponse> list() {
    return committees.findAllWithMembers().stream()
        .map(this::response)
        .toList();
  }

  @Transactional(readOnly = true)
  public List<CommitteeRepository.RouteOption> routeOptions() {
    return committees.findByGroupTypeOrderByName(GroupType.COMMITTEE);
  }

  @Transactional
  public CommitteeResponse create(CommitteeRequest request) {
    validateLeadership(request, null);
    Committee committee = new Committee(request.code().trim(), request.name().trim());
    committee.update(request.code().trim(), request.name().trim(), request.defaultSlaDays());
    committee.replaceMembers(Objects.requireNonNullElse(request.memberEmails(), List.of()), Objects.requireNonNullElse(request.memberObjectIds(), java.util.Map.of()));
    committee.setGroupType(request.groupType()); committee.setChairman(request.chairmanEmail());
    return response(committees.save(committee));
  }

  @Transactional
  public CommitteeResponse update(java.util.UUID id, CommitteeRequest request) {
    Committee committee = committees.findById(id)
        .orElseThrow(() -> new IllegalArgumentException("Committee not found"));
    validateLeadership(request, id);
    committee.update(request.code().trim(), request.name().trim(), request.defaultSlaDays());
    committee.replaceMembers(Objects.requireNonNullElse(request.memberEmails(), List.of()), Objects.requireNonNullElse(request.memberObjectIds(), java.util.Map.of()));
    committee.setGroupType(request.groupType()); committee.setChairman(request.chairmanEmail());
    return response(committee);
  }

  private void validateLeadership(CommitteeRequest request, java.util.UUID currentId) {
    if (request.chairmanEmail() != null && !request.chairmanEmail().isBlank()
        && (request.memberEmails() == null || request.memberEmails().stream().noneMatch(email -> email.equalsIgnoreCase(request.chairmanEmail()))))
      throw new IllegalArgumentException("Chairman must be included in the group membership");
    if (request.groupType() == GroupType.BOARD && committees.findAll().stream()
        .anyMatch(group -> group.getGroupType() == GroupType.BOARD && !group.getId().equals(currentId)))
      throw new IllegalArgumentException("Only one Board group may be configured");
  }

  private CommitteeResponse response(Committee committee) {
    return new CommitteeResponse(
        committee.getId(),
        committee.getCode(),
        committee.getName(),
        committee.getGroupType(),
        committee.getDefaultSlaDays(),
        committee.getMembers().stream().map(CommitteeMember::getEmail).toList(),
        committee.getMembers().stream().filter(member -> member.getEntraObjectId() != null)
            .collect(java.util.stream.Collectors.toMap(CommitteeMember::getEmail, CommitteeMember::getEntraObjectId)),
        committee.getMembers().stream().filter(CommitteeMember::isChairman).map(CommitteeMember::getEmail).findFirst().orElse(null));
  }
}
