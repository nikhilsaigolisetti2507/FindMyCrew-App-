package com.findmycrew.controller;

import com.findmycrew.dto.AuthResponseDto;
import com.findmycrew.dto.ForgotPasswordRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.LogoutRequest;
import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RefreshTokenRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.ResetPasswordRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public ResponseEntity<AuthResponseDto> register(@Valid @RequestBody RegisterRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.register(request));
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponseDto> login(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(authService.login(request));
    }

    @PostMapping("/demo-login")
    public ResponseEntity<AuthResponseDto> demoLogin() {
        return ResponseEntity.ok(authService.demoLogin());
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponseDto> refresh(@Valid @RequestBody RefreshTokenRequest request) {
        return ResponseEntity.ok(authService.refresh(request));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<MessageResponseDto> forgotPassword(
        @Valid @RequestBody ForgotPasswordRequest request
    ) {
        return ResponseEntity.ok(authService.requestPasswordReset(request));
    }

    @GetMapping("/reset-password/validate")
    public ResponseEntity<MessageResponseDto> validateResetPasswordToken(
        @RequestParam("token") String token
    ) {
        return ResponseEntity.ok(authService.validateResetToken(token));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<MessageResponseDto> resetPassword(
        @Valid @RequestBody ResetPasswordRequest request
    ) {
        return ResponseEntity.ok(authService.resetPassword(request));
    }

    @PostMapping("/logout")
    public ResponseEntity<MessageResponseDto> logout(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
        @RequestBody(required = false) LogoutRequest request
    ) {
        return ResponseEntity.ok(authService.logout(principal, authHeader, request));
    }
}
