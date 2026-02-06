export interface JmapSession {
  accounts: Record<string, { name: string; isPersonal: boolean }>;
  primaryAccounts: Record<string, string>;
  apiUrl: string;
  uploadUrl: string;
  downloadUrl: string;
}

export interface JmapEmailAddress {
  name: string | null;
  email: string;
}

export interface JmapEmail {
  id: string;
  blobId: string;
  threadId: string;
  mailboxIds: Record<string, boolean>;
  subject: string;
  from: JmapEmailAddress[] | null;
  to: JmapEmailAddress[] | null;
  cc: JmapEmailAddress[] | null;
  receivedAt: string;
  preview: string;
  bodyValues?: Record<string, { value: string; isEncodingProblem: boolean }>;
  textBody?: Array<{ partId: string; type: string }>;
  htmlBody?: Array<{ partId: string; type: string }>;
}

export interface JmapMailbox {
  id: string;
  name: string;
  role: string | null;
  totalEmails: number;
  unreadEmails: number;
}

export interface JmapIdentity {
  id: string;
  name: string;
  email: string;
}

export type JmapMethodCall = [string, Record<string, unknown>, string];

export interface JmapResponse {
  methodResponses: [string, Record<string, unknown>, string][];
  sessionState: string;
}
