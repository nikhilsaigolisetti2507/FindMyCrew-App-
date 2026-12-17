package com.findmycrew.controller;

import com.findmycrew.dto.ChatRoomSummaryDto;
import com.findmycrew.dto.MarkRoomDeliveredRequest;
import com.findmycrew.dto.MarkRoomReadRequest;
import com.findmycrew.dto.RoomChatClearDto;
import com.findmycrew.dto.RoomChatDeleteDto;
import com.findmycrew.dto.RoomChatDeliveryAckDto;
import com.findmycrew.dto.RoomChatHistoryResponseDto;
import com.findmycrew.dto.RoomChatMessageDto;
import com.findmycrew.dto.RoomChatReadAckDto;
import com.findmycrew.dto.RoomMessageDeleteScope;
import com.findmycrew.dto.RoomMessageInfoDto;
import com.findmycrew.dto.SendRoomMessageRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.RoomChatService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class RoomChatController {

    private final RoomChatService roomChatService;

    public RoomChatController(RoomChatService roomChatService) {
        this.roomChatService = roomChatService;
    }

    @GetMapping("/chat/rooms")
    public ResponseEntity<List<ChatRoomSummaryDto>> getChatRooms(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(roomChatService.getChatRoomsForUser(principal.getId()));
    }

    @GetMapping("/rooms/{roomId}/messages")
    public ResponseEntity<RoomChatHistoryResponseDto> getRoomMessages(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @RequestParam(required = false) Long beforeSeq,
        @RequestParam(defaultValue = "30") int limit
    ) {
        return ResponseEntity.ok(
            roomChatService.getRoomMessages(roomId, principal.getId(), beforeSeq, limit)
        );
    }

    @PostMapping("/rooms/{roomId}/messages")
    public ResponseEntity<RoomChatMessageDto> sendMessage(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody SendRoomMessageRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(roomChatService.sendMessage(roomId, principal.getId(), request));
    }

    @PostMapping("/rooms/{roomId}/messages/read")
    public ResponseEntity<RoomChatReadAckDto> markRoomAsRead(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @RequestBody(required = false) MarkRoomReadRequest request
    ) {
        Long upToSeq = request != null ? request.upToSeq() : null;
        return ResponseEntity.ok(
            roomChatService.markRoomAsRead(roomId, principal.getId(), upToSeq)
        );
    }

    @PostMapping("/rooms/{roomId}/messages/delivered")
    public ResponseEntity<RoomChatDeliveryAckDto> markRoomAsDelivered(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @RequestBody(required = false) MarkRoomDeliveredRequest request
    ) {
        Long upToSeq = request != null ? request.upToSeq() : null;
        return ResponseEntity.ok(
            roomChatService.markRoomAsDelivered(roomId, principal.getId(), upToSeq)
        );
    }

    @GetMapping("/rooms/{roomId}/messages/{messageId}/info")
    public ResponseEntity<RoomMessageInfoDto> getMessageInfo(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID messageId
    ) {
        return ResponseEntity.ok(
            roomChatService.getMessageInfo(roomId, messageId, principal.getId())
        );
    }

    @DeleteMapping("/rooms/{roomId}/messages")
    public ResponseEntity<RoomChatClearDto> clearChat(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(
            roomChatService.clearRoomChat(roomId, principal.getId())
        );
    }

    @DeleteMapping("/rooms/{roomId}/messages/{messageId}")
    public ResponseEntity<RoomChatDeleteDto> deleteMessage(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID messageId,
        @RequestParam(defaultValue = "ME") RoomMessageDeleteScope scope
    ) {
        return ResponseEntity.ok(
            roomChatService.deleteMessage(roomId, messageId, principal.getId(), scope)
        );
    }
}
