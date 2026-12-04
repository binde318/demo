package com.portal.demo.repository; import com.novabank.memo.entity.*;
import org.springframework.data.jpa.repository.JpaRepository; public interface MemoCommentRepository extends JpaRepository<MemoComment,UUID>{ List<MemoComment> findByMemoOrderByCreatedAtAsc(Memo memo); }
