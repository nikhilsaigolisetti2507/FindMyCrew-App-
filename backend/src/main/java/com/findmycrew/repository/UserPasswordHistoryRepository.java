package com.findmycrew.repository;

import com.findmycrew.model.UserPasswordHistory;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserPasswordHistoryRepository extends JpaRepository<UserPasswordHistory, UUID> {

    List<UserPasswordHistory> findByUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);

    List<UserPasswordHistory> findAllByUserIdOrderByCreatedAtDesc(UUID userId);
}
