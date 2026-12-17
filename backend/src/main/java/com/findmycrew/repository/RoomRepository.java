package com.findmycrew.repository;

import com.findmycrew.model.Room;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomRepository extends JpaRepository<Room, UUID> {

    boolean existsByInviteCodeIgnoreCase(String inviteCode);

    Optional<Room> findByInviteCodeIgnoreCase(String inviteCode);

    @Query("SELECT r FROM Room r JOIN FETCH r.createdBy WHERE r.id = :roomId")
    Optional<Room> findByIdWithCreator(@Param("roomId") UUID roomId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM Room r JOIN FETCH r.createdBy WHERE r.id = :roomId")
    Optional<Room> findByIdForUpdate(@Param("roomId") UUID roomId);
}
