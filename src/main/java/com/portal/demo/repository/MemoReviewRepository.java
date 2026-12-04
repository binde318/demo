package com.portal.demo.repository; import com.novabank.memo.entity.MemoReview;
import org.springframework.data.jpa.repository.JpaRepository; public interface MemoReviewRepository extends JpaRepository<MemoReview,UUID>{ Optional<MemoReview> findByStepAndActorObjectId(com.novabank.memo.entity.RouteStep step, String actorObjectId); }
