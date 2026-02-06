import { Agent, callable } from "agents";
import type { Env } from "../../types";
import { JmapClient } from "./client";

export class EmailAgent extends Agent<Env> {
  private _client: JmapClient | null = null;

  private get client(): JmapClient {
    if (!this._client) {
      this._client = new JmapClient(
        this.env.FASTMAIL_API_TOKEN,
        this.env.FASTMAIL_JMAP_URL,
      );
    }
    return this._client;
  }

  @callable()
  async searchEmails(query: string, limit?: number) {
    return this.client.searchEmails(query, limit ?? 10);
  }

  @callable()
  async getEmail(id: string) {
    return this.client.getEmail(id);
  }

  @callable()
  async listInbox(limit?: number) {
    return this.client.listInbox(limit ?? 20);
  }

  @callable()
  async sendEmail(params: {
    to: Array<{ name?: string; email: string }>;
    subject: string;
    body: string;
    cc?: Array<{ name?: string; email: string }>;
  }) {
    return this.client.sendEmail(params);
  }
}
