package com.portal.demo.entity;

import com.novabank.memo.enums.GroupType;
import jakarta.persistence.*;

@Entity @Table(name="memo_committee", uniqueConstraints=@UniqueConstraint(name="uk_memo_committee_code",columnNames="code"))
public class Committee {
  @Id @GeneratedValue(strategy=GenerationType.UUID) private UUID id;
  @Column(nullable=false) private String code;
  @Column(nullable=false) private String name;
  @Enumerated(EnumType.STRING) @Column(nullable=false) private GroupType groupType=GroupType.COMMITTEE;
  private Integer defaultSlaDays;
  @OneToMany(mappedBy="committee",cascade=CascadeType.ALL,orphanRemoval=true)
  @OrderBy("email ASC") private List<CommitteeMember> members=new ArrayList<>();

  protected Committee() {}

  public Committee(String code, String name) { this.code=code; this.name=name; }
  public UUID getId() { return id; }
  public String getCode() { return code; }
  public String getName() { return name; }
  public Integer getDefaultSlaDays() { return defaultSlaDays; } public GroupType getGroupType(){return groupType;}
  public List<CommitteeMember> getMembers() { return members; }
  public void update(String value, String label, Integer slaDays) { code=value; name=label; defaultSlaDays=slaDays; } public void setGroupType(GroupType value){groupType=value==null?GroupType.COMMITTEE:value;}

  /** Retains existing rows where possible so updates do not conflict with the member unique key. */
  public void replaceMembers(List<String> emails) { replaceMembers(emails, Map.of()); }

  /**
   * The email remains the notification address; Entra's object ID is the stable
   * authorization identity.  Omit an ID only for legacy members, which retain
   * their existing identity until Secretariat re-saves them from directory search.
   */
  public void replaceMembers(List<String> emails, Map<String, String> objectIds) {
    Set<String> requested = emails.stream()
        .map(String::trim)
        .filter(email -> !email.isBlank())
        .map(email -> email.toLowerCase(Locale.ROOT))
        .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));

    members.removeIf(member -> !requested.contains(member.getEmail()));
    Set<String> existing = members.stream()
        .map(CommitteeMember::getEmail)
        .collect(java.util.stream.Collectors.toSet());
    requested.stream()
        .filter(email -> !existing.contains(email))
        .map(email -> new CommitteeMember(this, email))
        .forEach(members::add);
    Map<String, String> requestedIds = objectIds.entrySet().stream()
        .filter(entry -> entry.getKey() != null && entry.getValue() != null)
        .collect(java.util.stream.Collectors.toMap(
            entry -> entry.getKey().trim().toLowerCase(Locale.ROOT),
            Map.Entry::getValue,
            (left, right) -> right));
    members.forEach(member -> {
      String objectId = requestedIds.get(member.getEmail());
      if (objectId != null && !objectId.isBlank()) member.setEntraObjectId(objectId);
    });
  }
  public void setChairman(String email){String selected=email==null?"":email.trim().toLowerCase(Locale.ROOT); members.forEach(member->member.setChairman(member.getEmail().equals(selected))); if(!selected.isBlank()&&members.stream().noneMatch(CommitteeMember::isChairman))throw new IllegalArgumentException("Chairman must be an existing group member");}
}
