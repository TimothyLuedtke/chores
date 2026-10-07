/**
 * Raised after a member who had connected Google Calendar is removed from
 * their household. Their connection row is already deleted. The listener uses
 * what is carried here to delete the calendar and withdraw access at Google.
 */
export const GOOGLE_CONNECTION_REMOVED = 'google.connection-removed';

export interface GoogleConnectionRemoved {
  refreshTokenEnc: string;
  calendarId: string | null;
}
