package com.findmycrew;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.CreateInvitationRequest;
import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.UpdateMemberRoleRequest;
import com.findmycrew.model.InvitationStatus;
import com.findmycrew.model.RoomInvitation;
import com.findmycrew.model.RoomRole;
import com.findmycrew.repository.RoomInvitationRepository;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class RoomAndInvitationIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private RoomInvitationRepository invitationRepository;

    private record TestUserSession(String userId, String token, String email) {
    }

    private TestUserSession registerUser(String name, String username, String email) throws Exception {
        RegisterRequest req = new RegisterRequest(
            name,
            username,
            email,
            "crewSecret123",
            "#789579",
            null
        );
        MvcResult result = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(req))
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode json = objectMapper.readTree(result.getResponse().getContentAsString());
        return new TestUserSession(
            json.get("user").get("id").asText(),
            json.get("accessToken").asText(),
            email
        );
    }

    @Test
    void unauthenticatedRequestsToRoomsAndInvitationsAreRejected() throws Exception {
        mockMvc.perform(
                post("/api/rooms")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new CreateRoomRequest("Weekend Crew", "Hiking trip", "compass", "#789579")
                    ))
            )
            .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/rooms"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void fullRoomLifecycleCreationJoiningLimitsInvitationsAndAuthorization() throws Exception {
        TestUserSession admin = registerUser("Alex Mercer", "alex.p3", "alex.p3@findmycrew.app");
        TestUserSession member = registerUser("Maya Lin", "maya.p3", "maya.p3@findmycrew.app");
        TestUserSession guest = registerUser("Sam Rivera", "sam.p3", "sam.p3@findmycrew.app");
        TestUserSession outsider = registerUser("Chris Park", "chris.p3", "chris.p3@findmycrew.app");

        // 1. Create room successfully as admin
        MvcResult createResult = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + admin.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new CreateRoomRequest("College Friends", "Our college friendship group", "compass", "#789579")
                    ))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.name").value("College Friends"))
            .andExpect(jsonPath("$.currentUserRole").value("ADMIN"))
            .andExpect(jsonPath("$.memberCount").value(1))
            .andExpect(jsonPath("$.inviteCode").isNotEmpty())
            .andReturn();

        JsonNode roomJson = objectMapper.readTree(createResult.getResponse().getContentAsString());
        String roomId = roomJson.get("id").asText();
        String initialInviteCode = roomJson.get("inviteCode").asText();

        // 4. Join room with invalid code -> 400 INVALID_INVITATION_CODE
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + member.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest("NOPE-9999")))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_INVITATION_CODE"));

        // 3. Join room with valid code
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + member.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(initialInviteCode)))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.room.id").value(roomId))
            .andExpect(jsonPath("$.room.currentUserRole").value("MEMBER"))
            .andExpect(jsonPath("$.room.memberCount").value(2));

        // 7. Joining same room twice returns 409 ALREADY_MEMBER
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + member.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(initialInviteCode)))
            )
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ALREADY_MEMBER"));

        // 8. Retrieve user's rooms
        mockMvc.perform(
                get("/api/rooms")
                    .header("Authorization", "Bearer " + member.token())
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].id").value(roomId));

        // 9. Retrieve room details as a member
        mockMvc.perform(
                get("/api/rooms/" + roomId)
                    .header("Authorization", "Bearer " + member.token())
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.room.name").value("College Friends"))
            .andExpect(jsonPath("$.members.length()").value(2));

        // 10. Retrieve room details as non-member -> 403 Forbidden
        mockMvc.perform(
                get("/api/rooms/" + roomId)
                    .header("Authorization", "Bearer " + outsider.token())
            )
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ROOM_ACCESS_DENIED"));

        // 17. Role-based auth: ordinary member cannot create invitation or promote self
        mockMvc.perform(
                post("/api/rooms/" + roomId + "/invitations")
                    .header("Authorization", "Bearer " + member.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new CreateInvitationRequest(24, 2, null, true)))
            )
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ADMIN_REQUIRED"));

        mockMvc.perform(
                put("/api/rooms/" + roomId + "/members/" + member.userId() + "/role")
                    .header("Authorization", "Bearer " + member.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new UpdateMemberRoleRequest(RoomRole.ADMIN)))
            )
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ADMIN_REQUIRED"));

        // 16. Verify invitation usage limit (maxUses = 1)
        MvcResult limitedInvResult = mockMvc.perform(
                post("/api/rooms/" + roomId + "/invitations")
                    .header("Authorization", "Bearer " + admin.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new CreateInvitationRequest(24, 1, null, true)))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.maxUses").value(1))
            .andExpect(jsonPath("$.status").value("ACTIVE"))
            .andReturn();
        JsonNode limitedInv = objectMapper.readTree(limitedInvResult.getResponse().getContentAsString());
        String limitedCode = limitedInv.get("invitationCode").asText();

        // Guest joins using the 1-use code
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + guest.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(limitedCode)))
            )
            .andExpect(status().isOk());

        // Outsider fails because usage limit is reached
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(limitedCode)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVITATION_FULL"));

        // 6. Revoked invitation rejects join
        MvcResult revocableResult = mockMvc.perform(
                post("/api/rooms/" + roomId + "/invitations")
                    .header("Authorization", "Bearer " + admin.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new CreateInvitationRequest(24, 5, null, false)))
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode revocableJson = objectMapper.readTree(revocableResult.getResponse().getContentAsString());
        String revocableId = revocableJson.get("id").asText();
        String revocableCode = revocableJson.get("invitationCode").asText();

        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/invitations/" + revocableId)
                    .header("Authorization", "Bearer " + admin.token())
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("REVOKED"));

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(revocableCode)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVITATION_REVOKED"));

        // 5. Expired invitation rejects join
        MvcResult expirableResult = mockMvc.perform(
                post("/api/rooms/" + roomId + "/invitations")
                    .header("Authorization", "Bearer " + admin.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new CreateInvitationRequest(24, 5, null, false)))
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode expirableJson = objectMapper.readTree(expirableResult.getResponse().getContentAsString());
        UUID expirableId = UUID.fromString(expirableJson.get("id").asText());
        String expirableCode = expirableJson.get("invitationCode").asText();

        RoomInvitation expirableEntity = invitationRepository.findById(expirableId).orElseThrow();
        expirableEntity.setExpiresAt(Instant.now().minus(2, ChronoUnit.HOURS));
        expirableEntity.setStatus(InvitationStatus.ACTIVE);
        invitationRepository.saveAndFlush(expirableEntity);

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(expirableCode)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVITATION_EXPIRED"));

        // 12. Attempt member removal as ordinary member -> 403
        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/members/" + guest.userId())
                    .header("Authorization", "Bearer " + member.token())
            )
            .andExpect(status().isForbidden());

        // 11. Remove member as administrator -> 200
        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/members/" + guest.userId())
                    .header("Authorization", "Bearer " + admin.token())
            )
            .andExpect(status().isOk());

        // 13a. Sole admin cannot leave while other members remain -> 400 ADMIN_TRANSFER_REQUIRED
        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/leave")
                    .header("Authorization", "Bearer " + admin.token())
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("ADMIN_TRANSFER_REQUIRED"));

        // 13b. Ordinary member leaves room -> 200
        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/leave")
                    .header("Authorization", "Bearer " + member.token())
            )
            .andExpect(status().isOk());

        // Promote outsider after they join so we also verify admin transfer + role update
        // Replaced initial invite code & its QR payload must be rejected immediately
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(initialInviteCode)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVITATION_REVOKED"));

        mockMvc.perform(
                post("/api/rooms/join-by-qr")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new JoinRoomRequest("findmycrew://join/" + initialInviteCode)
                    ))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVITATION_REVOKED"));

        MvcResult regenResult = mockMvc.perform(
                post("/api/rooms/" + roomId + "/invite-code/regenerate")
                    .header("Authorization", "Bearer " + admin.token())
            )
            .andExpect(status().isOk())
            .andReturn();
        String latestActiveCode = objectMapper
            .readTree(regenResult.getResponse().getContentAsString())
            .get("inviteCode")
            .asText();

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + outsider.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(latestActiveCode)))
            )
            .andExpect(status().isOk());

        // 15. Attempt room deletion as ordinary member -> 403
        mockMvc.perform(
                delete("/api/rooms/" + roomId)
                    .header("Authorization", "Bearer " + outsider.token())
            )
            .andExpect(status().isForbidden());

        // Admin promotes outsider to ADMIN, then original admin can leave!
        mockMvc.perform(
                put("/api/rooms/" + roomId + "/members/" + outsider.userId() + "/role")
                    .header("Authorization", "Bearer " + admin.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new UpdateMemberRoleRequest(RoomRole.ADMIN)))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.role").value("ADMIN"));

        mockMvc.perform(
                delete("/api/rooms/" + roomId + "/leave")
                    .header("Authorization", "Bearer " + admin.token())
            )
            .andExpect(status().isOk());

        // 14. New admin deletes the room cleanly
        mockMvc.perform(
                delete("/api/rooms/" + roomId)
                    .header("Authorization", "Bearer " + outsider.token())
            )
            .andExpect(status().isOk());

        assertThat(invitationRepository.findAllByRoomIdWithUsers(UUID.fromString(roomId))).isEmpty();
    }
}
