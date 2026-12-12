package com.findmycrew.repository;

import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomRole;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoomMemberRepository extends JpaRepository<RoomMember, UUID> {

    @Query("""
        SELECT rm FROM RoomMember rm
        JOIN FETCH rm.room r
        JOIN FETCH r.createdBy
        WHERE rm.user.id = :userId
          AND rm.membershipStatus = :status
          AND r.isActive = true
        ORDER BY r.updatedAt DESC
        """)
    List<RoomMember> findAllByUserIdAndStatusWithRoom(
        @Param("userId") UUID userId,
        @Param("status") MembershipStatus status
    );

    @Query("""
        SELECT rm FROM RoomMember rm
        JOIN FETCH rm.user u
        WHERE rm.room.id = :roomId
          AND rm.membershipStatus = :status
        ORDER BY rm.role ASC, rm.joinedAt ASC
        """)
    List<RoomMember> findAllByRoomIdAndStatusWithUser(
        @Param("roomId") UUID roomId,
        @Param("status") MembershipStatus status
    );

    @Query("""
        SELECT rm FROM RoomMember rm
        JOIN FETCH rm.user u
        WHERE rm.room.id IN :roomIds
          AND rm.membershipStatus = :status
        """)
    List<RoomMember> findAllByRoomIdsAndStatusWithUser(
        @Param("roomIds") java.util.Collection<UUID> roomIds,
        @Param("status") MembershipStatus status
    );

    @Query("""
        SELECT rm FROM RoomMember rm
        JOIN FETCH rm.user u
        JOIN FETCH rm.room r
        WHERE rm.room.id = :roomId
          AND rm.user.id = :userId
        """)
    Optional<RoomMember> findByRoomIdAndUserId(
        @Param("roomId") UUID roomId,
        @Param("userId") UUID userId
    );

    Optional<RoomMember> findByRoomIdAndUserIdAndMembershipStatus(
        UUID roomId,
        UUID userId,
        MembershipStatus status
    );

    boolean existsByRoomIdAndUserIdAndMembershipStatus(
        UUID roomId,
        UUID userId,
        MembershipStatus status
    );

    long countByRoomIdAndMembershipStatus(UUID roomId, MembershipStatus status);

    @Query("""
        SELECT rm.room.id, COUNT(rm.id)
        FROM RoomMember rm
        WHERE rm.room.id IN :roomIds AND rm.membershipStatus = :status
        GROUP BY rm.room.id
        """)
    List<Object[]> countActiveMembersByRoomIds(
        @Param("roomIds") java.util.Collection<UUID> roomIds,
        @Param("status") MembershipStatus status
    );

    long countByRoomIdAndRoleAndMembershipStatus(
        UUID roomId,
        RoomRole role,
        MembershipStatus status
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM RoomMember rm WHERE rm.room.id = :roomId")
    void deleteByRoomId(@Param("roomId") UUID roomId);
}
