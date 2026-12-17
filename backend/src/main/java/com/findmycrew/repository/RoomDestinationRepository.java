package com.findmycrew.repository;

import com.findmycrew.model.RoomDestination;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomDestinationRepository extends JpaRepository<RoomDestination, UUID> {

    @Query("SELECT d FROM RoomDestination d LEFT JOIN FETCH d.sharedBy WHERE d.roomId = :roomId")
    Optional<RoomDestination> findByRoomId(@Param("roomId") UUID roomId);

    @Modifying
    @Query("DELETE FROM RoomDestination d WHERE d.roomId = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
