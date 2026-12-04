package com.portal.demo.repository;
import com.novabank.memo.entity.ReminderPolicy;
import org.springframework.data.jpa.repository.JpaRepository;
public interface ReminderPolicyRepository extends JpaRepository<ReminderPolicy,UUID> { List<ReminderPolicy> findByEnabledTrue(); }
