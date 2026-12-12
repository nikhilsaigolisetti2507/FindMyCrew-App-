# FindMyCrew — Phase 3 Room & Invitation Database Design

FindMyCrew uses **Flyway** SQL migrations ([V1__init_users_and_reset_tokens.sql](file:///D:/FindMyCrew/backend/src/main/resources/db/migration/V1__init_users_and_reset_tokens.sql) and [V2__create_rooms_members_invitations.sql](file:///D:/FindMyCrew/backend/src/main/resources/db/migration/V2__create_rooms_members_invitations.sql)) paired with Hibernate `ddl-auto: validate` so JPA entities match database schemas across local dev (`H2 MODE=PostgreSQL`), tests, and production PostgreSQL.

See the complete PostgreSQL DDL reference in [postgresql-schema.sql](file:///D:/FindMyCrew/backend/src/main/resources/db/postgresql-schema.sql).

---

## 1. Non-Destructive Migration Strategy

- `spring.flyway.baseline-on-migrate=true` and `baseline-version=1` allow existing Phase 2 databases (`users`, `password_reset_tokens`) to upgrade seamlessly to Phase 3 (`V2`) without recreating or erasing user records.
- Empty databases apply both `V1` and `V2` sequentially before Hibernate validates entities.

---

## 2. Phase 3 Tables

### `rooms`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | Primary Key | Generated UUID |
| `room_name` | `VARCHAR(80)` | `NOT NULL` | Validated (3–80 chars) |
| `description` | `VARCHAR(255)` | Nullable | Room description/notes |
| `icon_name` | `VARCHAR(40)` | `NOT NULL DEFAULT 'compass'` | Preserved frontend icon ID |
| `accent_color` | `VARCHAR(16)` | `NOT NULL DEFAULT '#789579'` | Preserved frontend palette accent |
| `invite_code` | `VARCHAR(16)` | `NOT NULL UNIQUE` | Active `XXXX-XXXX` invite code (`uq_rooms_invite_code`) |
| `created_by` | `UUID` | `NOT NULL FK -> users(id) ON DELETE CASCADE` | Room creator/owner |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Last modification timestamp |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Active flag |

Indexes: `idx_rooms_created_by (created_by)`, `idx_rooms_active (is_active)`.

### `room_members`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | Primary Key | Generated UUID |
| `room_id` | `UUID` | `NOT NULL FK -> rooms(id) ON DELETE CASCADE` | Target room |
| `user_id` | `UUID` | `NOT NULL FK -> users(id) ON DELETE CASCADE` | Member user |
| `role` | `VARCHAR(16)` | `NOT NULL CHECK (role IN ('ADMIN', 'MEMBER'))` | Role authorization |
| `marker_color` | `VARCHAR(16)` | `NOT NULL DEFAULT '#789579'` | Member badge/marker color |
| `joined_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Membership timestamp |
| `membership_status` | `VARCHAR(16)` | `NOT NULL DEFAULT 'ACTIVE' CHECK (...)` | `'ACTIVE'`, `'LEFT'`, `'REMOVED'` |

Unique & Index Constraints:
- `uq_room_members_room_user UNIQUE (room_id, user_id)` prevents a user from holding duplicate memberships in the same room.
- Indexes: `idx_room_members_room (room_id)`, `idx_room_members_user (user_id)`.

### `room_invitations`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | Primary Key | Generated UUID |
| `room_id` | `UUID` | `NOT NULL FK -> rooms(id) ON DELETE CASCADE` | Target room |
| `invited_by` | `UUID` | `NOT NULL FK -> users(id) ON DELETE CASCADE` | Issuing administrator |
| `invited_user_id` | `UUID` | `Nullable FK -> users(id) ON DELETE SET NULL` | Optional direct friend invite target |
| `invitation_code` | `VARCHAR(16)` | `NOT NULL UNIQUE` | Secure `SecureRandom` `XXXX-XXXX` code |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Expiration timestamp |
| `status` | `VARCHAR(16)` | `NOT NULL DEFAULT 'ACTIVE' CHECK (...)` | `'ACTIVE'`, `'EXPIRED'`, `'REVOKED'`, `'FULL'` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Issue timestamp |
| `max_uses` | `INTEGER` | Nullable (`max_uses IS NULL OR max_uses > 0`) | Optional maximum join limit |
| `usage_count` | `INTEGER` | `NOT NULL DEFAULT 0` (`>= 0`) | Incremented atomically via `PESSIMISTIC_WRITE` row lock on join |

Indexes: `idx_room_invitations_code (invitation_code)`, `idx_room_invitations_room (room_id)`, `idx_room_invitations_invited_user (invited_user_id)`.

---

## 3. Code Generation & Validation Rules

1. Invitation codes use `SecureRandom` over `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (excluding ambiguous characters `I/O/0/1`) formatted as `XXXX-XXXX` and verified unique across both `rooms` and `room_invitations`.
2. Joining a room locks the matching `room_invitations` row (`PESSIMISTIC_WRITE`), checks active room status, checks revocation (`REVOKED`), expiry (`EXPIRED`), usage limits (`FULL`), direct-recipient match if targeted, and duplicate active membership before inserting the member and incrementing `usage_count`.
