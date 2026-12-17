package com.findmycrew.repository;

import com.findmycrew.model.EmailChangeToken;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EmailChangeTokenRepository extends JpaRepository<EmailChangeToken, UUID> {

    Optional<EmailChangeToken> findByTokenHash(String tokenHash);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailChangeToken t SET t.used = true WHERE t.user.id = :userId AND t.used = false")
    int invalidateAllActiveByUserId(@Param("userId") UUID userId);
}
