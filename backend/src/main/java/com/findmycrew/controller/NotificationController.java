package com.findmycrew.controller;

import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.NotificationPageDto;
import com.findmycrew.dto.NotificationPreferenceDto;
import com.findmycrew.dto.RegisterPushTokenRequest;
import com.findmycrew.dto.UpdateNotificationPreferenceRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.NotificationService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class NotificationController {

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    @GetMapping("/notifications")
    public ResponseEntity<NotificationPageDto> listNotifications(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "30") int size
    ) {
        return ResponseEntity.ok(
            notificationService.getNotificationsForUser(principal.getId(), page, size)
        );
    }

    @PostMapping("/notifications/{notificationId}/read")
    public ResponseEntity<MessageResponseDto> markRead(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID notificationId
    ) {
        notificationService.markRead(principal.getId(), notificationId);
        return ResponseEntity.ok(new MessageResponseDto("Notification marked as read."));
    }

    @PostMapping("/notifications/read-all")
    public ResponseEntity<MessageResponseDto> markAllRead(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        notificationService.markAllRead(principal.getId());
        return ResponseEntity.ok(new MessageResponseDto("All notifications marked as read."));
    }

    @GetMapping("/notifications/preferences")
    public ResponseEntity<NotificationPreferenceDto> getPreferences(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(notificationService.getPreferences(principal.getId()));
    }

    @PutMapping("/notifications/preferences")
    public ResponseEntity<NotificationPreferenceDto> updatePreferences(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestBody(required = false) UpdateNotificationPreferenceRequest request
    ) {
        return ResponseEntity.ok(notificationService.updatePreferences(principal.getId(), request));
    }

    @PostMapping("/push-tokens")
    public ResponseEntity<MessageResponseDto> registerPushToken(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody RegisterPushTokenRequest request
    ) {
        notificationService.registerPushToken(principal.getId(), request);
        return ResponseEntity.ok(new MessageResponseDto("Push notification token registered."));
    }

    @DeleteMapping("/push-tokens")
    public ResponseEntity<MessageResponseDto> deletePushToken(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestParam(required = false) String pushToken
    ) {
        notificationService.deletePushToken(principal.getId(), pushToken);
        return ResponseEntity.ok(new MessageResponseDto("Push notification token removed."));
    }
}
