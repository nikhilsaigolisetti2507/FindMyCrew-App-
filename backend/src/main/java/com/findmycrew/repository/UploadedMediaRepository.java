package com.findmycrew.repository;

import com.findmycrew.model.UploadedMedia;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UploadedMediaRepository extends JpaRepository<UploadedMedia, UUID> {
}
