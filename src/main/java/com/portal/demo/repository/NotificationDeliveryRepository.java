package com.portal.demo.repository;

import com.novabank.memo.entity.Memo;
import com.novabank.memo.entity.NotificationDelivery;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
public interface NotificationDeliveryRepository extends JpaRepository<NotificationDelivery,UUID> {
  /** New deliveries, and failed ones whose retry time has arrived, oldest first. */
  @Query("select delivery from NotificationDelivery delivery where delivery.status in ('PENDING', 'FAILED') and (delivery.nextAttemptAt is null or delivery.nextAttemptAt <= :now) order by delivery.createdAt asc")
  List<NotificationDelivery> findDue(@Param("now") Instant now, Pageable pageable);
  Page<NotificationDelivery> findByMemo(Memo memo, Pageable pageable);
  Optional<NotificationDelivery> findByIdAndMemo(UUID id, Memo memo);
  long countByMemoAndStatusIn(Memo memo, Collection<String> statuses);

  /** Claims a delivery only if another worker has not already taken it. */
  @Modifying(flushAutomatically = true, clearAutomatically = true)
  @Query("update NotificationDelivery delivery set delivery.status = 'SENDING', delivery.lastAttemptAt = :claimedAt where delivery.id = :id and delivery.status in ('PENDING', 'FAILED')")
  int claimPending(@Param("id") UUID id, @Param("claimedAt") Instant claimedAt);

  /** Removes finished deliveries (sent or given up) created before the cut-off. */
  @Modifying
  @org.springframework.transaction.annotation.Transactional
  @Query("delete from NotificationDelivery delivery where delivery.status in ('SENT', 'UNDELIVERABLE', 'ABANDONED') and delivery.createdAt < :before")
  int deleteFinishedBefore(@Param("before") Instant before);

  /** Makes deliveries available again when a worker stopped after claiming them. */
  @Modifying(flushAutomatically = true)
  @Query("update NotificationDelivery delivery set delivery.status = 'PENDING', delivery.error = 'Previous delivery claim expired' where delivery.status = 'SENDING' and delivery.lastAttemptAt < :before")
  int releaseExpiredClaims(@Param("before") Instant before);
}
