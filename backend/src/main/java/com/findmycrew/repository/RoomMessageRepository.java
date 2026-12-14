package com.findmycrew.repository;

import com.findmycrew.model.RoomMessage;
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
