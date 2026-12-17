package com.findmycrew.repository;

import com.findmycrew.model.RoomMessage;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomMessageRepository extends JpaRepository<RoomMessage, UUID> {

    @Query(value = "SELECT nextval('seq_room_messages')", nativeQuery = true)
    long nextMessageSeq();

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
          AND m.sender.id = :senderId
          AND m.clientMessageId = :clientMessageId
        """)
    Optional<RoomMessage> findByRoomIdAndSenderIdAndClientMessageId(
        @Param("roomId") UUID roomId,
        @Param("senderId") UUID senderId,
        @Param("clientMessageId") String clientMessageId
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.id = :messageId
          AND m.room.id = :roomId
        """)
    Optional<RoomMessage> findByIdAndRoomIdWithSenderAndRoom(
        @Param("messageId") UUID messageId,
        @Param("roomId") UUID roomId
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
          AND m.messageSeq > COALESCE(
              (SELECT rs.clearedBeforeSeq FROM RoomChatReadState rs WHERE rs.room.id = :roomId AND rs.user.id = :userId),
              0
          )
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageHidden h
              WHERE h.messageId = m.id AND h.userId = :userId
          )
        ORDER BY m.messageSeq DESC
        """)
    List<RoomMessage> findVisibleHistoryLatest(
        @Param("roomId") UUID roomId,
        @Param("userId") UUID userId,
        Pageable pageable
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
          AND m.messageSeq < :beforeSeq
          AND m.messageSeq > COALESCE(
              (SELECT rs.clearedBeforeSeq FROM RoomChatReadState rs WHERE rs.room.id = :roomId AND rs.user.id = :userId),
              0
          )
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageHidden h
              WHERE h.messageId = m.id AND h.userId = :userId
          )
        ORDER BY m.messageSeq DESC
        """)
    List<RoomMessage> findVisibleHistoryBeforeSeq(
        @Param("roomId") UUID roomId,
        @Param("userId") UUID userId,
        @Param("beforeSeq") long beforeSeq,
        Pageable pageable
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
          AND m.sender.id <> :recipientId
          AND m.messageSeq <= :upToSeq
          AND m.createdAt >= :joinedAt
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageReceipt r
              WHERE r.message.id = m.id AND r.recipient.id = :recipientId
          )
        """)
    List<RoomMessage> findMessagesMissingReceiptForRecipient(
        @Param("roomId") UUID roomId,
        @Param("recipientId") UUID recipientId,
        @Param("joinedAt") Instant joinedAt,
        @Param("upToSeq") long upToSeq
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
        ORDER BY m.messageSeq DESC
        """)
    List<RoomMessage> findHistoryLatest(@Param("roomId") UUID roomId, Pageable pageable);

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
          AND m.messageSeq < :beforeSeq
        ORDER BY m.messageSeq DESC
        """)
    List<RoomMessage> findHistoryBeforeSeq(
        @Param("roomId") UUID roomId,
        @Param("beforeSeq") long beforeSeq,
        Pageable pageable
    );

    @Query("""
        SELECT COALESCE(MAX(m.messageSeq), 0)
        FROM RoomMessage m
        WHERE m.room.id = :roomId
        """)
    long findTopMessageSeqByRoomId(@Param("roomId") UUID roomId);

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id = :roomId
        ORDER BY m.messageSeq DESC
        """)
    List<RoomMessage> findLatestMessageForRoom(@Param("roomId") UUID roomId, Pageable pageable);

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id IN :roomIds
          AND m.messageSeq > COALESCE(
              (SELECT rs.clearedBeforeSeq FROM RoomChatReadState rs WHERE rs.room.id = m.room.id AND rs.user.id = :userId),
              0
          )
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageHidden h
              WHERE h.messageId = m.id AND h.userId = :userId
          )
          AND m.messageSeq = (
              SELECT MAX(m2.messageSeq)
              FROM RoomMessage m2
              WHERE m2.room.id = m.room.id
                AND m2.messageSeq > COALESCE(
                    (SELECT rs2.clearedBeforeSeq FROM RoomChatReadState rs2 WHERE rs2.room.id = m.room.id AND rs2.user.id = :userId),
                    0
                )
                AND NOT EXISTS (
                    SELECT 1 FROM RoomMessageHidden h2
                    WHERE h2.messageId = m2.id AND h2.userId = :userId
                )
          )
        """)
    List<RoomMessage> findVisibleLatestMessagesByRoomIds(
        @Param("roomIds") Collection<UUID> roomIds,
        @Param("userId") UUID userId
    );

    @Query("""
        SELECT m FROM RoomMessage m
        JOIN FETCH m.sender
        JOIN FETCH m.room
        WHERE m.room.id IN :roomIds
          AND m.messageSeq IN (
              SELECT MAX(m2.messageSeq)
              FROM RoomMessage m2
              WHERE m2.room.id IN :roomIds
              GROUP BY m2.room.id
          )
        """)
    List<RoomMessage> findLatestMessagesByRoomIds(@Param("roomIds") Collection<UUID> roomIds);

    @Query("""
        SELECT m.room.id, COUNT(m.id)
        FROM RoomMessage m
        LEFT JOIN RoomChatReadState rs
          ON rs.room.id = m.room.id AND rs.user.id = :userId
        WHERE m.room.id IN :roomIds
          AND m.sender.id <> :userId
          AND m.deletedForEveryone = false
          AND m.messageSeq > COALESCE(rs.clearedBeforeSeq, 0)
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageHidden h
              WHERE h.messageId = m.id AND h.userId = :userId
          )
          AND m.messageSeq > COALESCE(rs.lastReadSeq, 0)
        GROUP BY m.room.id
        """)
    List<Object[]> countUnreadByRoomIds(
        @Param("userId") UUID userId,
        @Param("roomIds") Collection<UUID> roomIds
    );

    @Query("""
        SELECT COUNT(m.id)
        FROM RoomMessage m
        WHERE m.room.id = :roomId
          AND m.sender.id <> :userId
          AND m.deletedForEveryone = false
          AND m.messageSeq > COALESCE(
              (SELECT rs.clearedBeforeSeq FROM RoomChatReadState rs WHERE rs.room.id = :roomId AND rs.user.id = :userId),
              0
          )
          AND NOT EXISTS (
              SELECT 1 FROM RoomMessageHidden h
              WHERE h.messageId = m.id AND h.userId = :userId
          )
          AND m.messageSeq > :lastReadSeq
        """)
    long countUnreadForRoom(
        @Param("roomId") UUID roomId,
        @Param("userId") UUID userId,
        @Param("lastReadSeq") long lastReadSeq
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomMessage m WHERE m.room.id = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
