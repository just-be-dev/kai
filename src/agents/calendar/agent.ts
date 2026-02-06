import { Agent, callable } from "agents";
import type { Env } from "../../types";
import { CalDavClient } from "./client";

export class CalendarAgent extends Agent<Env> {
  private _client: CalDavClient | null = null;

  private get client(): CalDavClient {
    if (!this._client) {
      this._client = new CalDavClient(
        this.env.FASTMAIL_USERNAME,
        this.env.FASTMAIL_APP_PASSWORD,
        this.env.FASTMAIL_CALDAV_URL,
      );
    }
    return this._client;
  }

  @callable()
  async listCalendars() {
    return this.client.getCalendars();
  }

  @callable()
  async getEvents(calendarUrl: string, start: string, end: string) {
    return this.client.getEvents(
      calendarUrl,
      new Date(start),
      new Date(end),
    );
  }

  @callable()
  async createEvent(params: {
    calendarUrl: string;
    summary: string;
    description?: string;
    start: string;
    end: string;
    location?: string;
  }) {
    return this.client.createEvent(params);
  }
}
