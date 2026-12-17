package com.findmycrew.service;

import com.findmycrew.repository.RoomInvitationRepository;
import com.findmycrew.repository.RoomRepository;
import java.security.SecureRandom;
import java.util.Locale;
import org.springframework.stereotype.Component;

@Component
public class InviteCodeGenerator {

    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final RoomRepository roomRepository;
    private final RoomInvitationRepository roomInvitationRepository;

    public InviteCodeGenerator(
        RoomRepository roomRepository,
        RoomInvitationRepository roomInvitationRepository
    ) {
        this.roomRepository = roomRepository;
        this.roomInvitationRepository = roomInvitationRepository;
    }

    public String generateUniqueCode() {
        for (int attempt = 0; attempt < 25; attempt++) {
            String candidate = randomFormattedCode();
            if (!roomRepository.existsByInviteCodeIgnoreCase(candidate)
                && !roomInvitationRepository.existsByInvitationCodeIgnoreCase(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("Unable to generate a unique invitation code.");
    }

    public static String normalizeCode(String rawCode) {
        if (rawCode == null) {
            return "";
        }
        String candidate = extractCandidateFromPayload(rawCode);
        String alnum = candidate.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        if (alnum.length() == 8) {
            return alnum.substring(0, 4) + "-" + alnum.substring(4);
        }
        return candidate.trim().toUpperCase(Locale.ROOT);
    }

    private static String extractCandidateFromPayload(String rawInput) {
        String trimmed = rawInput.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            java.util.regex.Matcher jsonMatcher = java.util.regex.Pattern
                .compile("\"(?:invitationCode|inviteCode|code)\"\\s*:\\s*\"([^\"]+)\"", java.util.regex.Pattern.CASE_INSENSITIVE)
                .matcher(trimmed);
            if (jsonMatcher.find()) {
                return jsonMatcher.group(1).trim();
            }
        }
        java.util.regex.Matcher queryMatcher = java.util.regex.Pattern
            .compile("(?:[?&](?:code|inviteCode|invitationCode)=)([A-Za-z0-9-]+)", java.util.regex.Pattern.CASE_INSENSITIVE)
            .matcher(trimmed);
        if (queryMatcher.find()) {
            return queryMatcher.group(1).trim();
        }
        java.util.regex.Matcher pathMatcher = java.util.regex.Pattern
            .compile("(?:/join/|://join/)([A-Za-z0-9-]+)", java.util.regex.Pattern.CASE_INSENSITIVE)
            .matcher(trimmed);
        if (pathMatcher.find()) {
            return pathMatcher.group(1).trim();
        }
        return trimmed;
    }

    private String randomFormattedCode() {
        StringBuilder sb = new StringBuilder(9);
        for (int i = 0; i < 8; i++) {
            if (i == 4) {
                sb.append('-');
            }
            sb.append(ALPHABET.charAt(SECURE_RANDOM.nextInt(ALPHABET.length())));
        }
        return sb.toString();
    }
}
