package com.findmycrew.repository;

import com.findmycrew.model.RoomChatReadState;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomChatReadStateRepository extends JpaRepository<RoomChatReadState, UUID> {

    Optional<RoomChatReadState> findByRoomIdAndUserId(UUID roomId, UUID userId);

    List<RoomChatReadState> findAllByUserIdAndRoomIdIn(UUID userId, Collection<UUID> roomIds);

    @Query("""
        SELECT COALESCE(MAX(rs.lastReadSeq), 0)
        FROM RoomChatReadState rs
        WHERE rs.room.id = :roomId
          AND rs.user.id <> :excludeUserId
        """)
    long findMaxReadSeqByOtherMembers(
        @Param("roomId") UUID roomId,
        @Param("excludeUserId") UUID excludeUserId
    );

    @Query("""
        SELECT rs.room.id, MAX(rs.lastReadSeq)
        FROM RoomChatReadState rs
        WHERE rs.room.id IN :roomIds
          AND rs.user.id <> :excludeUserId
        GROUP BY rs.room.id
        """)
    List<Object[]> findMaxReadSeqByOtherMembersForRooms(
        @Param("roomIds") Collection<UUID> roomIds,
        @Param("excludeUserId") UUID excludeUserId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomChatReadState rs WHERE rs.room.id = :roomId AND rs.user.id = :userId")
    void deleteByRoomIdAndUserId(@Param("roomId") UUID roomId, @Param("userId") UUID userId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomChatReadState rs WHERE rs.room.id = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
