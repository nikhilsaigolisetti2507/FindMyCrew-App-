# FindMyCrew — Phase 3 Room, Membership & Invitation API Documentation

All endpoints below require an authenticated JWT Bearer token (`Authorization: Bearer <accessToken>`). The user's identity is extracted strictly from `UserPrincipal` in the validated Spring Security context (preventing IDOR tampering).

---

## 1. Rooms API (`/api/rooms`)

### `POST /api/rooms`
Creates a private room, assigns a unique `XXXX-XXXX` invitation code, adds the creator as `ADMIN` in `room_members`, and seeds an initial `ACTIVE` row in `room_invitations` inside a single transaction.
- **Request:**
  ```json
  {
    "roomName": "College Friends",
    "description": "Our college friendship group",
    "iconName": "compass",
    "accentColor": "#789579"
  }
  ```
- **Response (`201 Created`):** `RoomDto` (`id`, `name`, `description`, `inviteCode`, `iconName`, `accentColor`, `createdByUserId`, `createdByName`, `currentUserRole: "ADMIN"`, `isActive`, `memberCount`, `activeMemberCount`, `createdAt`, `updatedAt`).

### `GET /api/rooms`
Returns active rooms (`List<RoomDto>`) for the authenticated user only.

### `GET /api/rooms/{roomId}`
Returns full `RoomDetailsDto` (`room`, `members`, `invitations`) **only** to active members of `{roomId}`.
- **Non-members:** `403 Forbidden` (`code: "ROOM_ACCESS_DENIED"`).

### `DELETE /api/rooms/{roomId}/leave`
Removes the authenticated user's membership from `{roomId}`.
- **Sole Admin Guard:** If the requester is the only remaining `ADMIN` while other members still belong to the room, returns `400 Bad Request` (`code: "ADMIN_TRANSFER_REQUIRED"`). If they are the final remaining member, deactivates the room cleanly.

### `DELETE /api/rooms/{roomId}`
Deletes `{roomId}` along with its `room_invitations` and `room_members` records inside one transaction.
- **Authorization:** Restricted to active `ADMIN` members (`403 ADMIN_REQUIRED` for ordinary members/non-members).

---

## 2. Invitation Management API

### `POST /api/rooms/join-by-code`
Validates a room invitation code and adds the authenticated user as a `MEMBER`.
- **Request:** `{ "invitationCode": "ABCD-1234" }` (accepts with or without hyphen)
- **Response (`200 OK`):** `RoomDetailsDto`
- **Handled Error Codes:**
  - `400 INVALID_INVITATION_CODE` — Code does not exist
  - `400 INVITATION_EXPIRED` — Invitation past `expiresAt`
  - `400 INVITATION_REVOKED` — Revoked by admin
  - `400 INVITATION_FULL` — `usageCount >= maxUses`
  - `409 ALREADY_MEMBER` — User is already an active member
  - `403 INVITATION_FOR_OTHER_USER` — Personal invite issued to someone else

### `POST /api/rooms/{roomId}/invitations` *(Admin Only)*
Generates a new invitation code (`expiresInHours`, optional `maxUses`, optional `invitedUserId`, optional `rotateRoomCode`). Non-admins receive `403 ADMIN_REQUIRED`.
- **Response (`201 Created`):** `RoomInvitationDto`

### `GET /api/rooms/{roomId}/invitations`
Lists invitations (`List<RoomInvitationDto>`) for active members of `{roomId}` (with computed status `ACTIVE` / `EXPIRED` / `REVOKED` / `FULL`). Non-members receive `403 ROOM_ACCESS_DENIED`.

### `DELETE /api/rooms/{roomId}/invitations/{invitationId}` *(Admin Only)*
Revokes an invitation code (`status = REVOKED`). Non-admins receive `403 ADMIN_REQUIRED`.

### `GET /api/invitations/incoming` & `POST /api/invitations/{invitationId}/decline`
Lists active incoming invitations addressed to the authenticated user or allows the recipient to decline an invite addressed to them.

---

## 3. Member Management & User Search API

### `GET /api/rooms/{roomId}/members`
Lists active members (`List<RoomMemberDto>`) for members of `{roomId}`. Non-members receive `403 ROOM_ACCESS_DENIED`.

### `DELETE /api/rooms/{roomId}/members/{userId}` *(Admin Only)*
Removes a member from `{roomId}`. Guards against removing the final administrator (`400 CANNOT_REMOVE_LAST_ADMIN`). Non-admins receive `403 ADMIN_REQUIRED`.

### `PUT /api/rooms/{roomId}/members/{userId}/role` *(Admin Only)*
Updates a member's role (`{ "role": "ADMIN" | "MEMBER" }`). Prevents ordinary members from promoting themselves (`403 ADMIN_REQUIRED`) and blocks demoting the last remaining admin (`400 CANNOT_DEMOTE_LAST_ADMIN`).

### `GET /api/users/search?q={query}&roomId={roomId}`
Searches registered users by name, username, or email (excluding the requester and existing members of `roomId`) for sending room invitations.
