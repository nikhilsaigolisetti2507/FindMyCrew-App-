package com.findmycrew.controller;

import com.findmycrew.dto.ApiErrorResponse;
import com.findmycrew.dto.LocationShareStartRequest;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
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
public class LocationWebSocketController {

    private static final Logger log = LoggerFactory.getLogger(LocationWebSocketController.class);

    private final LocationService locationService;

    public LocationWebSocketController(LocationService locationService) {
        this.locationService = locationService;
    }

    @MessageMapping("/rooms/{roomId}/location/update")
    public void handleLocationUpdate(
        @DestinationVariable String roomId,
        @Valid @Payload LocationUpdateRequest payload,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        UUID parsedRoomId = parseRoomId(roomId);
        locationService.updateLocation(userPrincipal.getId(), payload, parsedRoomId);
    }

    @MessageMapping("/rooms/{roomId}/location/start")
    public void handleStartSharing(
        @DestinationVariable String roomId,
        @Payload(required = false) LocationShareStartRequest payload,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        parseRoomId(roomId);
        locationService.startSharing(userPrincipal.getId(), payload);
    }

    @MessageMapping("/rooms/{roomId}/location/stop")
    public void handleStopSharing(
        @DestinationVariable String roomId,
        Principal principal
    ) {
        UserPrincipal userPrincipal = requirePrincipal(principal);
        parseRoomId(roomId);
        locationService.stopSharing(userPrincipal.getId());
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
            : "Invalid WebSocket location payload.";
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
        log.warn("WebSocket message processing error: {}", ex.getMessage());
        return new ApiErrorResponse(
            Instant.now(),
            500,
            "Internal Server Error",
            "WS_PROCESSING_ERROR",
            "Unable to process real-time location event.",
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
