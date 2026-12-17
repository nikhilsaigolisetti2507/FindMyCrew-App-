package com.findmycrew.repository;

import com.findmycrew.model.RoomMessageHidden;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomMessageHiddenRepository extends JpaRepository<RoomMessageHidden, UUID> {

    boolean existsByMessageIdAndUserId(UUID messageId, UUID userId);

    @Query("""
        SELECT h.messageId FROM RoomMessageHidden h
        WHERE h.userId = :userId
          AND h.messageId IN :messageIds
        """)
    List<UUID> findHiddenMessageIdsForUser(
        @Param("userId") UUID userId,
        @Param("messageIds") Collection<UUID> messageIds
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
        DELETE FROM RoomMessageHidden h
        WHERE h.messageId IN (SELECT m.id FROM RoomMessage m WHERE m.room.id = :roomId)
        """)
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
