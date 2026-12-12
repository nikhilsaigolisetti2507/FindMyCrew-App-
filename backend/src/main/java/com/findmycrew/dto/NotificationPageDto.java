package com.findmycrew.dto;

import java.util.List;

public record NotificationPageDto(
    List<NotificationItemDto> items,
    long unreadCount,
    int page,
    int size,
    long totalElements,
    int totalPages,
    boolean hasMore
) {
}
