package com.findmycrew.dto;

import com.findmycrew.model.RoomRole;
import jakarta.validation.constraints.NotNull;

public record UpdateMemberRoleRequest(
    @NotNull(message = "Role is required (ADMIN or MEMBER).")
    RoomRole role
) {
}
