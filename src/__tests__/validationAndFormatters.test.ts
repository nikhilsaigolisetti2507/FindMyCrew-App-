import {
  formatAccuracy,
  formatCoordinates,
  formatSpeed,
  generateMockInviteCode,
  getInitials,
  getPresenceLabel,
  normalizeInviteCode,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validateInviteCode,
  validatePassword,
  validateRoomName,
  validateUsername,
} from '../utils';

describe('Validation helpers', () => {
  it('validates email addresses correctly', () => {
    expect(validateEmail('').isValid).toBe(false);
    expect(validateEmail('not-an-email').isValid).toBe(false);
    expect(validateEmail('alex@findmycrew.app').isValid).toBe(true);
  });

  it('validates passwords and confirmation matching', () => {
    expect(validatePassword('').isValid).toBe(false);
    expect(validatePassword('12345').isValid).toBe(false);
    expect(validatePassword('crewpass123').isValid).toBe(true);

    expect(validateConfirmPassword('crewpass123', 'mismatch').isValid).toBe(false);
    expect(validateConfirmPassword('crewpass123', 'crewpass123').isValid).toBe(true);
  });

  it('validates full names, usernames, and room names', () => {
    expect(validateFullName('A').isValid).toBe(false);
    expect(validateFullName('Maya Lin').isValid).toBe(true);

    expect(validateUsername('ab').isValid).toBe(false);
    expect(validateUsername('invalid name!').isValid).toBe(false);
    expect(validateUsername('maya.lin').isValid).toBe(true);

    expect(validateRoomName('Hi').isValid).toBe(false);
    expect(validateRoomName('Weekend Roadtrip').isValid).toBe(true);
  });

  it('normalizes and validates invite codes', () => {
    expect(normalizeInviteCode('cafe9025')).toBe('CAFE-9025');
    expect(normalizeInviteCode('ca-fe-90-25')).toBe('CAFE-9025');
    expect(validateInviteCode('CAFE-9025').isValid).toBe(true);
    expect(validateInviteCode('AB').isValid).toBe(false);
  });

  it('generates formatted mock invite codes', () => {
    const code = generateMockInviteCode('Roadtrip');
    expect(code).toMatch(/^[A-Z0-9]{4}-[0-9]{4}$/);
  });

  it('computes initials and formats telemetry values', () => {
    expect(getInitials('Alex Mercer')).toBe('AM');
    expect(getInitials('Maya')).toBe('MA');
    expect(formatSpeed(0)).toBe('Stationary');
    expect(formatSpeed(5)).toBe('18 km/h');
    expect(formatAccuracy(8.4)).toBe('±8 m');
    expect(formatCoordinates(37.7879, -122.4074)).toBe(
      '37.7879° N, 122.4074° W'
    );
    expect(getPresenceLabel('ONLINE')).toBe('Sharing Live');
    expect(getPresenceLabel('SHARING_DISABLED')).toBe('Sharing Off');
    expect(getPresenceLabel('OFFLINE')).toBe('Offline');
  });
});
