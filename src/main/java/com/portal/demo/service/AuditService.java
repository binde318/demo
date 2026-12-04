package com.portal.demo.service;

import com.novabank.memo.entity.*;
import com.novabank.memo.repository.*;
import org.springframework.stereotype.Service;
@Service public class AuditService { private final AuditEventRepository events; private final CurrentUser user; public AuditService(AuditEventRepository events,CurrentUser user){this.events=events;this.user=user;} public void log(Memo memo,String actor,String action,Object before,Object after,String comment){events.save(new AuditEvent(memo,actor,user.objectId(),user.email(),user.displayName(),action,String.valueOf(before),String.valueOf(after),comment));} }
