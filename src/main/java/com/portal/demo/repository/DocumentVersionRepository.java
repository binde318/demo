package com.portal.demo.repository;

import com.novabank.memo.entity.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
public interface DocumentVersionRepository extends JpaRepository<DocumentVersion,UUID> { List<DocumentVersion> findByMemoOrderByVersionNumberDesc(Memo memo); Optional<DocumentVersion> findByIdAndMemoReference(UUID id, String reference); boolean existsByMemo(Memo memo); @Query("select distinct d.memo.id from DocumentVersion d where d.memo.id in :memoIds and d.supportingDocument = false") Set<UUID> findMemoIdsWithDocuments(@Param("memoIds") Collection<UUID> memoIds); @Query("select coalesce(max(d.versionNumber),0) from DocumentVersion d where d.memo = :memo and d.supportingDocument = false") int findMaxVersion(Memo memo); @Query("select coalesce(max(d.versionNumber),0) from DocumentVersion d where d.memo = :memo and d.supportingDocument = true") int findMaxSupportingVersion(Memo memo); }
