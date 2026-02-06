export interface Env {
  AI: Ai;
  ASSETS: Fetcher;
  ORCHESTRATOR: DurableObjectNamespace;
  EMAIL_AGENT: DurableObjectNamespace;
  CALENDAR_AGENT: DurableObjectNamespace;
  TASK_AGENT: DurableObjectNamespace;
  FASTMAIL_API_TOKEN: string;
  FASTMAIL_APP_PASSWORD: string;
  FASTMAIL_USERNAME: string;
  FASTMAIL_JMAP_URL: string;
  FASTMAIL_CALDAV_URL: string;
}
