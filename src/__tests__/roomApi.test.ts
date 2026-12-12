import { roomApiService } from '../services/api/roomApi';
import { invitationApiService } from '../services/api/invitationApi';
import { memberApiService } from '../services/api/memberApi';
import { ApiRequestError } from '../services/api/httpClient';
import { tokenStorage } from '../services/storage/tokenStorage';

describe('Phase 3 roomApiService, invitationApiService & memberApiService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    await tokenStorage.saveToken('phase3-jwt-token', true);
    jest.clearAllMocks();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await tokenStorage.clearToken();
  });

  it('creates and fetches rooms with Bearer auth header and maps response DTOs', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            id: 'room-101',
            name: 'College Friends',
            description: 'Campus group',
            inviteCode: 'COLL-7788',
            iconName: 'compass',
            accentColor: '#789579',
            createdByUserId: 'usr-1',
            createdByName: 'Alex Mercer',
            currentUserRole: 'ADMIN',
            isActive: true,
            memberCount: 1,
            activeMemberCount: 0,
            createdAt: '2026-12-10T10:00:00Z',
            updatedAt: '2026-12-10T10:00:00Z',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify([
            {
              id: 'room-101',
              name: 'College Friends',
              description: 'Campus group',
              inviteCode: 'COLL-7788',
              iconName: 'compass',
              accentColor: '#789579',
              createdByUserId: 'usr-1',
              createdByName: 'Alex Mercer',
              currentUserRole: 'ADMIN',
              isActive: true,
              memberCount: 1,
              activeMemberCount: 0,
              createdAt: '2026-12-10T10:00:00Z',
              updatedAt: '2026-12-10T10:00:00Z',
            },
          ]),
      });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const created = await roomApiService.createRoom({
      roomName: 'College Friends',
      description: 'Campus group',
      iconName: 'compass',
      accentColor: '#789579',
    });
    expect(created.inviteCode).toBe('COLL-7788');
    expect(created.currentUserRole).toBe('ADMIN');

    const rooms = await roomApiService.getRooms();
    expect(rooms).toHaveLength(1);
    expect(rooms[0].name).toBe('College Friends');

    const firstInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect((firstInit.headers as Record<string, string>).Authorization).toBe(
      'Bearer phase3-jwt-token'
    );
  });

  it('joins room by code and classifies invitation & permission errors', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            room: {
              id: 'room-202',
              name: 'Trail Crew',
              description: 'Weekend hike',
              inviteCode: 'HIKE-2026',
              iconName: 'walk',
              accentColor: '#4F8460',
              createdByUserId: 'usr-2',
              createdByName: 'Maya Lin',
              currentUserRole: 'MEMBER',
              isActive: true,
              memberCount: 2,
              activeMemberCount: 0,
              createdAt: '2026-12-10T10:00:00Z',
              updatedAt: '2026-12-10T10:00:00Z',
            },
            members: [
              {
                id: 'rm-1',
                roomId: 'room-202',
                userId: 'usr-2',
                user: {
                  id: 'usr-2',
                  fullName: 'Maya Lin',
                  username: 'maya.lin',
                  email: 'maya@findmycrew.app',
                  avatarColor: '#4F8460',
                  avatarInitials: 'ML',
                  createdAt: '2026-12-10T09:00:00Z',
                },
                role: 'ADMIN',
                membershipStatus: 'ACTIVE',
                markerColor: '#4F8460',
                joinedAt: '2026-12-10T10:00:00Z',
              },
            ],
            invitations: [
              {
                id: 'inv-1',
                roomId: 'room-202',
                roomName: 'Trail Crew',
                roomIconName: 'walk',
                roomAccentColor: '#4F8460',
                invitedByUserId: 'usr-2',
                invitedByName: 'Maya Lin',
                invitedUserId: null,
                invitationCode: 'HIKE-2026',
                status: 'ACTIVE',
                expiresAt: '2026-12-17T10:00:00Z',
                createdAt: '2026-12-10T10:00:00Z',
                maxUses: 5,
                usageCount: 1,
              },
            ],
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            status: 400,
            code: 'INVITATION_EXPIRED',
            message: 'This invitation code has expired.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () =>
          JSON.stringify({
            status: 403,
            code: 'ADMIN_REQUIRED',
            message: 'Only room administrators can perform this action.',
          }),
      });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const details = await invitationApiService.joinRoomByCode({
      invitationCode: 'HIKE-2026',
    });
    expect(details.room.id).toBe('room-202');
    expect(details.members[0].presenceStatus).toBe('SHARING_DISABLED');
    expect(details.invitations[0].invitationLink).toContain('HIKE-2026');

    await expect(
      invitationApiService.joinRoomByCode({ invitationCode: 'OLD0-0000' })
    ).rejects.toMatchObject({
      errorType: 'INVITATION_EXPIRED',
      status: 400,
    } satisfies Partial<ApiRequestError>);

    await expect(
      memberApiService.removeMember('room-202', 'usr-2')
    ).rejects.toMatchObject({
      errorType: 'FORBIDDEN',
      status: 403,
    } satisfies Partial<ApiRequestError>);
  });
});
