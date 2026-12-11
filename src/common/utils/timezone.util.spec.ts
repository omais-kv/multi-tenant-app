import { formatLastActiveLabel, isValidIanaTimeZone } from './timezone.util';

describe('timezone.util', () => {
  describe('isValidIanaTimeZone', () => {
    it('accepts known IANA zones', () => {
      expect(isValidIanaTimeZone('Asia/Karachi')).toBe(true);
      expect(isValidIanaTimeZone('America/New_York')).toBe(true);
    });

    it('rejects blank or invalid zones', () => {
      expect(isValidIanaTimeZone('')).toBe(false);
      expect(isValidIanaTimeZone('Not/AZone')).toBe(false);
    });
  });

  describe('formatLastActiveLabel', () => {
    it('returns null for empty values', () => {
      expect(formatLastActiveLabel(null, 'Asia/Karachi')).toBeNull();
      expect(formatLastActiveLabel(undefined, 'Asia/Karachi')).toBeNull();
      expect(formatLastActiveLabel('', 'Asia/Karachi')).toBeNull();
    });

    it('formats today in the workspace timezone', () => {
      const now = new Date();
      const label = formatLastActiveLabel(now, 'Asia/Karachi');
      expect(label).toMatch(/^Last active today, \d{1,2}:\d{2} (AM|PM)$/);
    });

    it('formats a prior day with month and day in the workspace timezone', () => {
      const label = formatLastActiveLabel('2024-01-15T12:00:00.000Z', 'UTC');
      expect(label).toBe('Last active Jan 15, 12:00 PM');
    });
  });
});
