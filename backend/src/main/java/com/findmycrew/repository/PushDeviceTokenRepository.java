package com.findmycrew.repository;

import com.findmycrew.model.PushDeviceToken;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PushDeviceTokenRepository extends JpaRepository<PushDeviceToken, UUID> {

    Optional<PushDeviceToken> findByUserIdAndPushToken(UUID userId, String pushToken);

    List<PushDeviceToken> findAllByUserId(UUID userId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM PushDeviceToken p WHERE p.user.id = :userId AND (:pushToken IS NULL OR p.pushToken = :pushToken)")
    void deleteForUserOrToken(@Param("userId") UUID userId, @Param("pushToken") String pushToken);
}
