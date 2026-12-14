package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class StitchFeaturesIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    private record Session(String userId, String token, String fullName) {
    }

    private Session registerUser(String tag, Boolean termsAccepted) {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("fullName", "User " + tag);
        body.put("username", tag.toLowerCase() + "_" + unique);
        body.put("email", tag.toLowerCase() + "-" + unique + "@findmycrew.test");
        body.put("password", "Password123!");
        body.put("avatarColor", "#2B2D2F");
        if (termsAccepted != null) {
            body.put("termsAccepted", termsAccepted);
        }

        ResponseEntity<JsonNode> res = restTemplate.postForEntity("/api/auth/register", body, JsonNode.class);
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return new Session(
            res.getBody().get("user").get("id").asText(),
            res.getBody().get("accessToken").asText(),
            res.getBody().get("user").get("fullName").asText()
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    @Test
    void registrationTermsConsentAndSharingPrecisionWorkCleanly() {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        ResponseEntity<JsonNode> rejected = restTemplate.postForEntity(
            "/api/auth/register",
            Map.of(
                "fullName", "No Consent",
                "username", "noconsent_" + unique,
                "email", "noconsent-" + unique + "@findmycrew.test",
                "password", "Password123!",
                "termsAccepted", false
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, rejected.getStatusCode());
        assertEquals("TERMS_REQUIRED", rejected.getBody().get("code").asText());

        Session user = registerUser("TermsOk", true);
        ResponseEntity<JsonNode> meRes = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(user.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, meRes.getStatusCode());
        assertNotNull(meRes.getBody().get("termsAcceptedAt").asText());
        assertEquals("PRECISE", meRes.getBody().get("sharingPrecision").asText());

        ResponseEntity<JsonNode> updated = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "fullName", "User TermsOk",
                    "username", meRes.getBody().get("username").asText(),
                    "sharingPrecision", "APPROXIMATE"
                ),
                authHeaders(user.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, updated.getStatusCode());
        assertEquals("APPROXIMATE", updated.getBody().get("sharingPrecision").asText());
    }

    @Test
    void approvalRequiredRoomWorkflowAndDirectInviteAccept() {
        Session host = registerUser("Host", true);
        Session guest = registerUser("Guest", true);
        Session directInvitee = registerUser("Invited", true);

        ResponseEntity<JsonNode> createRes = restTemplate.exchange(
            "/api/rooms",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "roomName", "Tahoe Approval Crew",
                    "description", "Host approval test",
                    "iconName", "compass",
                    "accentColor", "#2B2D2F",
                    "requireApproval", true
                ),
                authHeaders(host.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, createRes.getStatusCode());
        assertTrue(createRes.getBody().get("requireApproval").asBoolean());
        String roomId = createRes.getBody().get("id").asText();
        String inviteCode = createRes.getBody().get("inviteCode").asText();

        ResponseEntity<JsonNode> joinRes = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", inviteCode), authHeaders(guest.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, joinRes.getStatusCode());
        assertEquals("PENDING_APPROVAL", joinRes.getBody().get("membershipOutcome").asText());
        assertEquals(0, joinRes.getBody().get("members").size());

        // Pending member must NOT read room messages yet
        ResponseEntity<JsonNode> blockedChat = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(guest.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, blockedChat.getStatusCode());

        // Host sees pending request and approves
        ResponseEntity<JsonNode> pendingList = restTemplate.exchange(
            "/api/rooms/" + roomId + "/join-requests",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(host.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, pendingList.getStatusCode());
        assertEquals(1, pendingList.getBody().size());
        assertEquals(guest.userId(), pendingList.getBody().get(0).get("userId").asText());

        ResponseEntity<JsonNode> approved = restTemplate.exchange(
            "/api/rooms/" + roomId + "/join-requests/" + guest.userId() + "/approve",
            HttpMethod.POST,
            new HttpEntity<>(authHeaders(host.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, approved.getStatusCode());
        assertEquals("ACTIVE", approved.getBody().get("membershipStatus").asText());

        ResponseEntity<JsonNode> allowedChat = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(guest.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, allowedChat.getStatusCode());

        // Direct invitation can be accepted directly via /api/invitations/{id}/accept
        ResponseEntity<JsonNode> directInvite = restTemplate.exchange(
            "/api/rooms/" + roomId + "/invitations",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("invitedUserId", directInvitee.userId()),
                authHeaders(host.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, directInvite.getStatusCode());
        String invitationId = directInvite.getBody().get("id").asText();

        ResponseEntity<JsonNode> accepted = restTemplate.exchange(
            "/api/invitations/" + invitationId + "/accept",
            HttpMethod.POST,
            new HttpEntity<>(authHeaders(directInvitee.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, accepted.getStatusCode());
        assertEquals("JOINED", accepted.getBody().get("membershipOutcome").asText());
    }

    @Test
    void locationTelemetryBatteryPlaceAndChatPinsPopulateActivityFeed() {
        Session alice = registerUser("Alice", true);
        Session bob = registerUser("Bob", true);

        ResponseEntity<JsonNode> createRes = restTemplate.exchange(
            "/api/rooms",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "roomName", "High Sierra Crew",
                    "description", "Pin & telemetry test",
                    "iconName", "compass",
                    "accentColor", "#2B2D2F",
                    "requireApproval", false
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, createRes.getStatusCode());
        String roomId = createRes.getBody().get("id").asText();
        String inviteCode = createRes.getBody().get("inviteCode").asText();

        ResponseEntity<JsonNode> joinRes = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", inviteCode), authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, joinRes.getStatusCode());

        long ts = Instant.now().toEpochMilli();
        ResponseEntity<JsonNode> startShare = restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "latitude", 38.9582,
                    "longitude", -120.1103,
                    "accuracy", 6.5,
                    "deviceTimestamp", ts,
                    "batteryLevel", 76,
                    "placeLabel", "Emerald Bay Trailhead"
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, startShare.getStatusCode());
        assertEquals(76, startShare.getBody().get("latestLocation").get("batteryLevel").asInt());
        assertEquals("Emerald Bay Trailhead", startShare.getBody().get("latestLocation").get("placeLabel").asText());

        // Low battery triggers low-signal alert for peers
        ResponseEntity<JsonNode> lowBatUpdate = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 38.9590,
                    "longitude", -120.1110,
                    "accuracy", 8.0,
                    "deviceTimestamp", ts + 3000L,
                    "updateSequence", 5,
                    "batteryLevel", 12,
                    "placeLabel", "Inspiration Point"
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, lowBatUpdate.getStatusCode());
        assertEquals(12, lowBatUpdate.getBody().get("batteryLevel").asInt());
        assertEquals("Inspiration Point", lowBatUpdate.getBody().get("placeLabel").asText());

        // Send LOCATION_PIN and IMAGE chat messages
        ResponseEntity<JsonNode> pinMsg = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "messageType", "LOCATION_PIN",
                    "content", "Dropped the trailhead pin!",
                    "latitude", 38.9582,
                    "longitude", -120.1103,
                    "locationAccuracy", 8.0,
                    "placeLabel", "Emerald Bay Trailhead"
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, pinMsg.getStatusCode());
        assertEquals("LOCATION_PIN", pinMsg.getBody().get("messageType").asText());
        assertEquals("Emerald Bay Trailhead", pinMsg.getBody().get("placeLabel").asText());

        ResponseEntity<JsonNode> invalidImgMsg = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "messageType", "IMAGE",
                    "content", "Bad image",
                    "mediaUrl", "javascript:alert(1)"
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, invalidImgMsg.getStatusCode());

        ResponseEntity<JsonNode> imgMsg = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "messageType", "IMAGE",
                    "content", "View from camp",
                    "mediaUrl", "https://example.com/view.jpg"
                ),
                authHeaders(bob.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, imgMsg.getStatusCode());
        assertEquals("IMAGE", imgMsg.getBody().get("messageType").asText());
        assertFalse(imgMsg.getBody().get("mediaUrl").asText().isBlank());

        // Activity feed has real DB events for the room
        ResponseEntity<JsonNode> activityRes = restTemplate.exchange(
            "/api/rooms/activity",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, activityRes.getStatusCode());
        assertTrue(activityRes.getBody().size() >= 3);

        // Bob has LOW_SIGNAL_ALERT notification
        ResponseEntity<JsonNode> notifRes = restTemplate.exchange(
            "/api/notifications",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, notifRes.getStatusCode());
        boolean foundLowSignal = false;
        for (JsonNode n : notifRes.getBody().get("items")) {
            if ("LOW_SIGNAL_ALERT".equals(n.get("eventType").asText())) {
                foundLowSignal = true;
                break;
            }
        }
        assertTrue(foundLowSignal);
    }
}
