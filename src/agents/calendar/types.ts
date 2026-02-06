export interface CalendarInfo {
  url: string;
  displayName: string;
  color?: string;
  ctag?: string;
}

export interface CalendarEvent {
  uid: string;
  summary: string;
  description?: string;
  dtstart: string;
  dtend: string;
  location?: string;
  rrule?: string;
}

export interface CreateEventParams {
  calendarUrl: string;
  summary: string;
  description?: string;
  start: string;
  end: string;
  location?: string;
}
