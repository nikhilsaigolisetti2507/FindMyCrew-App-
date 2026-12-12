package com.findmycrew.repository;

import com.findmycrew.model.NotificationPreference;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface NotificationPreferenceRepository extends JpaRepository<NotificationPreference, UUID> {

    List<NotificationPreference> findAllByUserIdIn(Collection<UUID> userIds);
}
