package com.findmycrew.repository;

import com.findmycrew.model.SyncedLocationFix;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SyncedLocationFixRepository extends JpaRepository<SyncedLocationFix, UUID> {

    @Query("""
        SELECT s.clientFixId
        FROM SyncedLocationFix s
        WHERE s.user.id = :userId AND s.clientFixId IN :fixIds
    """)
    Set<String> findExistingFixIds(
        @Param("userId") UUID userId,
        @Param("fixIds") List<String> fixIds
    );

    @Modifying
    @Query("DELETE FROM SyncedLocationFix s WHERE s.user.id = :userId")
    void deleteAllByUserId(@Param("userId") UUID userId);

    @Modifying
    @Query("DELETE FROM SyncedLocationFix s WHERE s.syncedAt < :cutoff")
    void deleteOlderThan(@Param("cutoff") Instant cutoff);
}
