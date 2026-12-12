package com.findmycrew.controller;

import com.findmycrew.dto.UpdateProfileRequest;
import com.findmycrew.dto.UserDto;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.UserService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/me")
    public ResponseEntity<UserDto> getCurrentUser(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(userService.getCurrentUser(principal.getId()));
    }

    @PutMapping("/me")
    public ResponseEntity<UserDto> updateCurrentUser(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody UpdateProfileRequest request
    ) {
        return ResponseEntity.ok(userService.updateProfile(principal.getId(), request));
    }

    @GetMapping("/search")
    public ResponseEntity<List<UserDto>> searchUsers(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestParam(name = "q", required = false) String query,
        @RequestParam(name = "roomId", required = false) UUID roomId
    ) {
        return ResponseEntity.ok(userService.searchUsers(principal.getId(), query, roomId));
    }
}
