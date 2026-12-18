package com.findmycrew.repository;

import com.findmycrew.model.InvitationStatus;
import com.findmycrew.model.RoomInvitation;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomInvitationRepository extends JpaRepository<RoomInvitation, UUID> {

    boolean existsByInvitationCodeIgnoreCase(String invitationCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT inv FROM RoomInvitation inv WHERE UPPER(inv.invitationCode) = UPPER(:code)")
    Optional<RoomInvitation> findByInvitationCodeForUpdate(@Param("code") String code);

    @Query("SELECT inv.room.id FROM RoomInvitation inv WHERE UPPER(inv.invitationCode) = UPPER(:code)")
    Optional<UUID> findRoomIdByInvitationCode(@Param("code") String code);

    @Query("""
        SELECT inv FROM RoomInvitation inv
        JOIN FETCH inv.room r
        WHERE UPPER(inv.invitationCode) = UPPER(:code)
        """)
    Optional<RoomInvitation> findByInvitationCodeWithRoom(@Param("code") String code);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
        SELECT inv FROM RoomInvitation inv
        WHERE inv.room.id = :roomId
          AND inv.invitedUser IS NULL
          AND inv.status = com.findmycrew.model.InvitationStatus.ACTIVE
        """)
    List<RoomInvitation> findActiveOpenRoomInvitationsForUpdate(@Param("roomId") UUID roomId);

    @Query("""
        SELECT inv FROM RoomInvitation inv
        JOIN FETCH inv.invitedBy
        LEFT JOIN FETCH inv.invitedUser
        JOIN FETCH inv.room r
        WHERE inv.room.id = :roomId
        ORDER BY inv.createdAt DESC
        """)
    List<RoomInvitation> findAllByRoomIdWithUsers(@Param("roomId") UUID roomId);

    @Query("""
        SELECT inv FROM RoomInvitation inv
        JOIN FETCH inv.room r
        JOIN FETCH r.createdBy
        JOIN FETCH inv.invitedBy
        WHERE inv.invitedUser.id = :userId
          AND inv.status = :status
          AND r.isActive = true
        ORDER BY inv.createdAt DESC
        """)
    List<RoomInvitation> findIncomingByUserIdAndStatus(
        @Param("userId") UUID userId,
        @Param("status") InvitationStatus status
    );

    Optional<RoomInvitation> findByIdAndRoomId(UUID id, UUID roomId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomInvitation inv WHERE inv.room.id = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
