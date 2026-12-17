package com.findmycrew.repository;

import com.findmycrew.model.RoomMessageReceipt;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomMessageReceiptRepository extends JpaRepository<RoomMessageReceipt, UUID> {

    Optional<RoomMessageReceipt> findByMessageIdAndRecipientId(UUID messageId, UUID recipientId);

    @Query("""
        SELECT r FROM RoomMessageReceipt r
        JOIN FETCH r.recipient
        WHERE r.message.id = :messageId
        """)
    List<RoomMessageReceipt> findAllByMessageIdWithRecipient(@Param("messageId") UUID messageId);

    @Query("""
        SELECT r FROM RoomMessageReceipt r
        WHERE r.message.id IN :messageIds
        """)
    List<RoomMessageReceipt> findAllByMessageIdIn(@Param("messageIds") Collection<UUID> messageIds);

    @Query("""
        SELECT r FROM RoomMessageReceipt r
        JOIN FETCH r.message m
        WHERE r.roomId IN :roomIds
          AND r.recipient.id = :recipientId
          AND r.deliveredAt IS NULL
        """)
    List<RoomMessageReceipt> findUndeliveredForUserInRooms(
        @Param("roomIds") Collection<UUID> roomIds,
        @Param("recipientId") UUID recipientId
    );

    @Query("""
        SELECT r FROM RoomMessageReceipt r
        JOIN FETCH r.message m
        WHERE r.roomId = :roomId
          AND r.recipient.id = :recipientId
          AND m.messageSeq <= :upToSeq
          AND r.readAt IS NULL
        """)
    List<RoomMessageReceipt> findUnreadForUserInRoomUpToSeq(
        @Param("roomId") UUID roomId,
        @Param("recipientId") UUID recipientId,
        @Param("upToSeq") long upToSeq
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomMessageReceipt r WHERE r.roomId = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomMessageReceipt r WHERE r.roomId = :roomId AND r.recipient.id = :recipientId")
    void deleteByRoomIdAndRecipientId(@Param("roomId") UUID roomId, @Param("recipientId") UUID recipientId);
}
