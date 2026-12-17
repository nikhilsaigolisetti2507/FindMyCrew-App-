package com.findmycrew.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    public static final String AUTH_ERROR_CODE_ATTR = "findmycrew.authErrorCode";

    private final JwtService jwtService;
    private final CustomUserDetailsService userDetailsService;
    private final TokenSessionService tokenSessionService;

    public JwtAuthenticationFilter(
        JwtService jwtService,
        CustomUserDetailsService userDetailsService,
        TokenSessionService tokenSessionService
    ) {
        this.jwtService = jwtService;
        this.userDetailsService = userDetailsService;
        this.tokenSessionService = tokenSessionService;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return HttpMethod.OPTIONS.matches(request.getMethod());
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String authHeader = request.getHeader("Authorization");
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            filterChain.doFilter(request, response);
            return;
        }

        String token = authHeader.substring(7).trim();
        if (!token.isEmpty()
            && SecurityContextHolder.getContext().getAuthentication() == null) {
            try {
                Claims claims = jwtService.parseClaims(token);
                String jti = jwtService.extractJti(claims);
                if (jti != null && tokenSessionService.isAccessTokenRevoked(jti)) {
                    request.setAttribute(AUTH_ERROR_CODE_ATTR, "TOKEN_REVOKED");
                    SecurityContextHolder.clearContext();
                    filterChain.doFilter(request, response);
                    return;
                }
                UUID userId = UUID.fromString(claims.getSubject());
                UserPrincipal principal = userDetailsService.loadUserById(userId);
                String activeSessionId = principal.getActiveSessionId();
                if (activeSessionId == null || activeSessionId.isBlank()) {
                    request.setAttribute(AUTH_ERROR_CODE_ATTR, "TOKEN_REVOKED");
                    SecurityContextHolder.clearContext();
                    filterChain.doFilter(request, response);
                    return;
                }
                String tokenSessionId = jwtService.extractSessionId(claims);
                if (tokenSessionId == null || !activeSessionId.equals(tokenSessionId)) {
                    request.setAttribute(AUTH_ERROR_CODE_ATTR, "SESSION_REPLACED");
                    SecurityContextHolder.clearContext();
                    filterChain.doFilter(request, response);
                    return;
                }
                UsernamePasswordAuthenticationToken authToken =
                    new UsernamePasswordAuthenticationToken(
                        principal,
                        null,
                        principal.getAuthorities()
                    );
                authToken.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                SecurityContextHolder.getContext().setAuthentication(authToken);
            } catch (ExpiredJwtException ex) {
                request.setAttribute(AUTH_ERROR_CODE_ATTR, "TOKEN_EXPIRED");
                SecurityContextHolder.clearContext();
            } catch (JwtException | IllegalArgumentException | UsernameNotFoundException ex) {
                request.setAttribute(AUTH_ERROR_CODE_ATTR, "INVALID_TOKEN");
                SecurityContextHolder.clearContext();
            }
        }

        filterChain.doFilter(request, response);
    }
}
