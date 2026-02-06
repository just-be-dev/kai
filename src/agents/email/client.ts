import type {
  JmapSession,
  JmapEmail,
  JmapMailbox,
  JmapIdentity,
  JmapMethodCall,
  JmapResponse,
} from "./types";

const JMAP_USING = [
  "urn:ietf:params:jmap:core",
  "urn:ietf:params:jmap:mail",
  "urn:ietf:params:jmap:submission",
];

export class JmapClient {
  private token: string;
  private sessionUrl: string;
  private accountId: string | null = null;
  private apiUrl: string | null = null;

  constructor(token: string, sessionUrl: string) {
    this.token = token;
    this.sessionUrl = sessionUrl;
  }

  private async ensureInitialized() {
    if (this.accountId && this.apiUrl) return;
    const res = await fetch(this.sessionUrl, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) throw new Error(`JMAP session failed: ${res.status}`);
    const session = (await res.json()) as JmapSession;
    this.accountId =
      session.primaryAccounts["urn:ietf:params:jmap:mail"] ??
      Object.keys(session.accounts)[0]!;
    this.apiUrl = session.apiUrl;
  }

  private async request(methodCalls: JmapMethodCall[]): Promise<JmapResponse> {
    await this.ensureInitialized();
    const res = await fetch(this.apiUrl!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ using: JMAP_USING, methodCalls }),
    });
    if (!res.ok) throw new Error(`JMAP request failed: ${res.status}`);
    return (await res.json()) as JmapResponse;
  }

  async searchEmails(query: string, limit = 10): Promise<JmapEmail[]> {
    const response = await this.request([
      [
        "Email/query",
        {
          accountId: this.accountId,
          filter: { text: query },
          sort: [{ property: "receivedAt", isAscending: false }],
          limit,
        },
        "0",
      ],
      [
        "Email/get",
        {
          accountId: this.accountId,
          "#ids": { resultOf: "0", name: "Email/query", path: "/ids" },
          properties: [
            "id",
            "subject",
            "from",
            "to",
            "receivedAt",
            "preview",
          ],
        },
        "1",
      ],
    ]);

    const getResult = response.methodResponses.find(
      (r) => r[0] === "Email/get",
    );
    return ((getResult?.[1] as Record<string, unknown>)?.list ??
      []) as JmapEmail[];
  }

  async getEmail(id: string): Promise<JmapEmail | null> {
    const response = await this.request([
      [
        "Email/get",
        {
          accountId: this.accountId,
          ids: [id],
          properties: [
            "id",
            "subject",
            "from",
            "to",
            "cc",
            "receivedAt",
            "preview",
            "bodyValues",
            "textBody",
            "htmlBody",
          ],
          fetchTextBodyValues: true,
        },
        "0",
      ],
    ]);

    const getResult = response.methodResponses.find(
      (r) => r[0] === "Email/get",
    );
    const list = ((getResult?.[1] as Record<string, unknown>)?.list ??
      []) as JmapEmail[];
    return list[0] ?? null;
  }

  async listInbox(limit = 20): Promise<JmapEmail[]> {
    // First find the inbox mailbox
    const mbResponse = await this.request([
      [
        "Mailbox/query",
        {
          accountId: this.accountId,
          filter: { role: "inbox" },
        },
        "0",
      ],
      [
        "Mailbox/get",
        {
          accountId: this.accountId,
          "#ids": { resultOf: "0", name: "Mailbox/query", path: "/ids" },
        },
        "1",
      ],
    ]);

    const mbGet = mbResponse.methodResponses.find(
      (r) => r[0] === "Mailbox/get",
    );
    const mailboxes = ((mbGet?.[1] as Record<string, unknown>)?.list ??
      []) as JmapMailbox[];
    const inbox = mailboxes[0];
    if (!inbox) throw new Error("Inbox not found");

    // Now query emails in inbox
    const response = await this.request([
      [
        "Email/query",
        {
          accountId: this.accountId,
          filter: { inMailbox: inbox.id },
          sort: [{ property: "receivedAt", isAscending: false }],
          limit,
        },
        "0",
      ],
      [
        "Email/get",
        {
          accountId: this.accountId,
          "#ids": { resultOf: "0", name: "Email/query", path: "/ids" },
          properties: [
            "id",
            "subject",
            "from",
            "to",
            "receivedAt",
            "preview",
          ],
        },
        "1",
      ],
    ]);

    const getResult = response.methodResponses.find(
      (r) => r[0] === "Email/get",
    );
    return ((getResult?.[1] as Record<string, unknown>)?.list ??
      []) as JmapEmail[];
  }

  async sendEmail(params: {
    to: Array<{ name?: string; email: string }>;
    subject: string;
    body: string;
    cc?: Array<{ name?: string; email: string }>;
  }): Promise<{ success: boolean; emailId?: string }> {
    // Get identity for from address
    const identityResponse = await this.request([
      ["Identity/get", { accountId: this.accountId }, "0"],
    ]);

    const identityResult = identityResponse.methodResponses.find(
      (r) => r[0] === "Identity/get",
    );
    const identities = ((identityResult?.[1] as Record<string, unknown>)
      ?.list ?? []) as JmapIdentity[];
    const identity = identities[0];
    if (!identity) throw new Error("No identity found");

    const draftId = "draft-1";
    const response = await this.request([
      [
        "Email/set",
        {
          accountId: this.accountId,
          create: {
            [draftId]: {
              from: [{ name: identity.name, email: identity.email }],
              to: params.to,
              cc: params.cc ?? [],
              subject: params.subject,
              bodyValues: { body: { value: params.body, charset: "utf-8" } },
              textBody: [{ partId: "body", type: "text/plain" }],
              mailboxIds: {},
            },
          },
        },
        "0",
      ],
      [
        "EmailSubmission/set",
        {
          accountId: this.accountId,
          create: {
            sub1: {
              identityId: identity.id,
              emailId: "#draft-1",
            },
          },
        },
        "1",
      ],
    ]);

    const setResult = response.methodResponses.find(
      (r) => r[0] === "Email/set",
    );
    const created = (setResult?.[1] as Record<string, unknown>)
      ?.created as Record<string, { id: string }> | undefined;
    return {
      success: !!created?.[draftId],
      emailId: created?.[draftId]?.id,
    };
  }
}
