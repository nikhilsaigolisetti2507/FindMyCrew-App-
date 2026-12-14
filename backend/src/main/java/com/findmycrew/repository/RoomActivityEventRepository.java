package com.findmycrew.repository;

import com.findmycrew.model.RoomActivityEvent;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomActivityEventRepository extends JpaRepository<RoomActivityEvent, UUID> {

    @Query("""
        SELECT e FROM RoomActivityEvent e
        JOIN FETCH e.room r
        LEFT JOIN FETCH e.actor a
        WHERE e.room.id IN :roomIds
        ORDER BY e.createdAt DESC
        """)
    List<RoomActivityEvent> findRecentByRoomIds(
        @Param("roomIds") Collection<UUID> roomIds,
        Pageable pageable
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomActivityEvent e WHERE e.room.id = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
