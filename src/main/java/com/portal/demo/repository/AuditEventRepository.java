package com.portal.demo.repository;
import com.novabank.memo.entity.*;
import org.springframework.data.jpa.repository.JpaRepository;
public interface AuditEventRepository extends JpaRepository<AuditEvent,UUID> { List<AuditEvent> findByActorEntraObjectIdAndActionInOrderByOccurredAtDesc(String objectId, Collection<String> actions); List<AuditEvent> findByMemoOrderByOccurredAtAsc(Memo memo); }
