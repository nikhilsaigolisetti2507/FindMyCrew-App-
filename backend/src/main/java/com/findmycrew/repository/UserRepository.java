package com.findmycrew.repository;

import com.findmycrew.model.User;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmailIgnoreCase(String email);

    Optional<User> findByUsernameIgnoreCase(String username);

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByUsernameIgnoreCase(String username);

    @Query("""
        SELECT u FROM User u
        WHERE LOWER(u.fullName) LIKE LOWER(CONCAT('%', :query, '%'))
           OR LOWER(u.username) LIKE LOWER(CONCAT('%', :query, '%'))
           OR LOWER(u.email) LIKE LOWER(CONCAT('%', :query, '%'))
        ORDER BY u.fullName ASC
        """)
    List<User> searchUsers(@Param("query") String query, Pageable pageable);

    @Modifying(clearAutomatically = false, flushAutomatically = true)
    @Transactional
    @Query("UPDATE User u SET u.lastActiveAt = :timestamp WHERE u.id = :userId")
    int touchLastActiveAt(@Param("userId") UUID userId, @Param("timestamp") Instant timestamp);
}
