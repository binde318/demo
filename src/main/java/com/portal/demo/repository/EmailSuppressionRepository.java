package com.portal.demo.repository;

import com.novabank.memo.entity.EmailSuppression;
import org.springframework.data.jpa.repository.JpaRepository;
public interface EmailSuppressionRepository extends JpaRepository<EmailSuppression,String> {}
