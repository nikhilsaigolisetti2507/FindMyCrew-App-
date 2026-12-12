package com.findmycrew.repository;

import com.findmycrew.model.UserLatestLocation;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserLatestLocationRepository extends JpaRepository<UserLatestLocation, UUID> {

    @Query("""
        SELECT l FROM UserLatestLocation l
        JOIN FETCH l.user
        WHERE l.user.id = :userId
        """)
    Optional<UserLatestLocation> findByUserIdWithUser(@Param("userId") UUID userId);

    Optional<UserLatestLocation> findByUserId(UUID userId);

    @Query("""
        SELECT l FROM UserLatestLocation l
        JOIN FETCH l.user
        WHERE l.user.id IN :userIds
        """)
    List<UserLatestLocation> findAllByUserIdsWithUser(@Param("userIds") Collection<UUID> userIds);
}
