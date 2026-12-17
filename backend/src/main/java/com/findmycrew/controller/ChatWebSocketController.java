package com.findmycrew.controller;

import com.findmycrew.dto.ApiErrorResponse;
import com.findmycrew.dto.MarkRoomDeliveredRequest;
import com.findmycrew.dto.MarkRoomReadRequest;
import com.findmycrew.dto.SendRoomMessageRequest;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.RoomChatService;
import jakarta.validation.Valid;
import java.security.Principal;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;

@Controller
public class ChatWebSocketController {

    private static final Logger log = LoggerFactory.getLogger(ChatWebSocketController.class);

    private final RoomChatService roomChatService;

    public ChatWebSocketController(RoomChatService roomChatService) {
        this.roomChatService = roomChatService;
    }

    @MessageMapping("/rooms/{roomId}/chat/send")
    public void handleSendMessage(
        @DestinationVariable String roomId,
        @Valid @Payload SendRoomMessageRequest payload,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        UUID parsedRoomId = parseRoomId(roomId);
        roomChatService.sendMessage(parsedRoomId, userPrincipal.getId(), payload);
    }

    @MessageMapping("/rooms/{roomId}/chat/read")
    public void handleMarkRead(
        @DestinationVariable String roomId,
        @Payload(required = false) MarkRoomReadRequest payload,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        UUID parsedRoomId = parseRoomId(roomId);
        Long upToSeq = payload != null ? payload.upToSeq() : null;
        roomChatService.markRoomAsRead(parsedRoomId, userPrincipal.getId(), upToSeq);
    }

    @MessageMapping("/rooms/{roomId}/chat/delivered")
    public void handleMarkDelivered(
        @DestinationVariable String roomId,
        @Payload(required = false) MarkRoomDeliveredRequest payload,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        UUID parsedRoomId = parseRoomId(roomId);
        Long upToSeq = payload != null ? payload.upToSeq() : null;
        roomChatService.markRoomAsDelivered(parsedRoomId, userPrincipal.getId(), upToSeq);
    }

    @MessageExceptionHandler(BadRequestException.class)
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleBadRequest(BadRequestException ex) {
        return new ApiErrorResponse(
            Instant.now(),
            400,
            "Bad Request",
            ex.getCode(),
            ex.getMessage(),
            "/ws",
            Map.of()
        );
    }

    @MessageExceptionHandler({ForbiddenException.class, AccessDeniedException.class})
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleForbidden(Exception ex) {
        String code = ex instanceof ForbiddenException fex ? fex.getCode() : "FORBIDDEN";
        return new ApiErrorResponse(
            Instant.now(),
            403,
            "Forbidden",
            code,
            ex.getMessage(),
            "/ws",
            Map.of()
        );
    }

    @MessageExceptionHandler(ResourceNotFoundException.class)
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleNotFound(ResourceNotFoundException ex) {
        return new ApiErrorResponse(
            Instant.now(),
            404,
            "Not Found",
            ex.getCode(),
            ex.getMessage(),
            "/ws",
            Map.of()
        );
    }

    @MessageExceptionHandler(MethodArgumentNotValidException.class)
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleValidation(MethodArgumentNotValidException ex) {
        String message = ex.getBindingResult() != null
            && ex.getBindingResult().getFieldError() != null
            ? ex.getBindingResult().getFieldError().getDefaultMessage()
            : "Invalid chat message payload.";
        return new ApiErrorResponse(
            Instant.now(),
            400,
            "Bad Request",
            "VALIDATION_ERROR",
            message,
            "/ws",
            Map.of()
        );
    }

    @MessageExceptionHandler(Throwable.class)
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleGenericError(Throwable ex) {
        log.warn("WebSocket chat processing error: {}", ex.getMessage());
        return new ApiErrorResponse(
            Instant.now(),
            500,
            "Internal Server Error",
            "WS_CHAT_ERROR",
            "Unable to process real-time chat event.",
            "/ws",
            Map.of()
        );
    }

    private UserPrincipal requirePrincipal(Principal rawPrincipal) {
        if (rawPrincipal instanceof Authentication auth
            && auth.getPrincipal() instanceof UserPrincipal userPrincipal) {
            return userPrincipal;
        }
        throw new ForbiddenException("UNAUTHORIZED", "Authenticated WebSocket session required.");
    }

    private UUID parseRoomId(String rawRoomId) {
        try {
            return UUID.fromString(rawRoomId);
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("INVALID_ROOM_ID", "Invalid room identifier.");
        }
    }
}
