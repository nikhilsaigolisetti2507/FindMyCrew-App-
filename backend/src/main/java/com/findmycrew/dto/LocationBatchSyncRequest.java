package com.findmycrew.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.util.List;

public record LocationBatchSyncRequest(
    @NotEmpty(message = "At least one buffered GPS location is required.")
    @Size(max = 500, message = "A single sync batch cannot exceed 500 GPS fixes.")
    List<@Valid OfflineLocationPointRequest> points
) {
}
