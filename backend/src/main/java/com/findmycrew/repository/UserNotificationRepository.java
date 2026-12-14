package com.findmycrew.repository;

import com.findmycrew.model.UserNotification;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserNotificationRepository extends JpaRepository<UserNotification, UUID> {

    @Query("""
        SELECT n FROM UserNotification n
        LEFT JOIN FETCH n.room
        LEFT JOIN FETCH n.actor
        WHERE n.recipient.id = :recipientId
        ORDER BY n.createdAt DESC
        """)
    Page<UserNotification> findAllByRecipientIdOrderByCreatedAtDesc(
        @Param("recipientId") UUID recipientId,
        Pageable pageable
    );

    long countByRecipientIdAndReadFalse(UUID recipientId);

    boolean existsByRecipientIdAndDedupKeyAndCreatedAtAfter(
        UUID recipientId,
        String dedupKey,
        Instant after
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE UserNotification n SET n.read = true WHERE n.recipient.id = :recipientId AND n.id = :notificationId")
    int markRead(@Param("recipientId") UUID recipientId, @Param("notificationId") UUID notificationId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE UserNotification n SET n.read = true WHERE n.recipient.id = :recipientId AND n.read = false")
    int markAllRead(@Param("recipientId") UUID recipientId);

    @Modifying(flushAutomatically = true)
    @Query("""
        UPDATE UserNotification n
        SET n.actionStatus = :status, n.read = true
        WHERE n.recipient.id = :recipientId
          AND n.relatedInvitationId = :invitationId
        """)
    int updateActionStatusByInvitationId(
        @Param("recipientId") UUID recipientId,
        @Param("invitationId") UUID invitationId,
        @Param("status") String status
    );

    @Modifying(flushAutomatically = true)
    @Query("""
        UPDATE UserNotification n
        SET n.actionStatus = :status, n.read = true
        WHERE n.room.id = :roomId
          AND n.relatedUserId = :relatedUserId
          AND n.eventType = com.findmycrew.model.NotificationEventType.JOIN_REQUEST
        """)
    int updateJoinRequestActionStatus(
        @Param("roomId") UUID roomId,
        @Param("relatedUserId") UUID relatedUserId,
        @Param("status") String status
    );
}
