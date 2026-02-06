import { tool, type ToolSet } from "ai";
import { z } from "zod/v3";
import { getAgentByName } from "agents";
import type { Env } from "../../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- DO RPC stubs are untyped at namespace level
async function getEmailAgent(env: Env): Promise<any> {
  return getAgentByName(env.EMAIL_AGENT as any, "default");
}

export function createEmailTools(env: Env) {
  return {
    search_emails: tool({
      description: "Search emails by query string",
      inputSchema: z.object({
        query: z.string().describe("Search query"),
        limit: z.number().optional().describe("Max results (default 10)"),
      }),
      execute: async ({ query, limit }) => {
        const agent = await getEmailAgent(env);
        return agent.searchEmails(query, limit ?? 10);
      },
    }),

    get_email: tool({
      description: "Get full email content by ID",
      inputSchema: z.object({
        id: z.string().describe("Email ID"),
      }),
      execute: async ({ id }) => {
        const agent = await getEmailAgent(env);
        return agent.getEmail(id);
      },
    }),

    list_inbox: tool({
      description: "List recent inbox emails",
      inputSchema: z.object({
        limit: z.number().optional().describe("Max results (default 20)"),
      }),
      execute: async ({ limit }) => {
        const agent = await getEmailAgent(env);
        return agent.listInbox(limit ?? 20);
      },
    }),

    send_email: tool({
      description: "Send an email",
      inputSchema: z.object({
        to: z.array(z.object({ name: z.string().optional(), email: z.string() })).describe("Recipients"),
        subject: z.string().describe("Email subject"),
        body: z.string().describe("Email body (plain text)"),
        cc: z.array(z.object({ name: z.string().optional(), email: z.string() })).optional().describe("CC recipients"),
      }),
      execute: async (params) => {
        const agent = await getEmailAgent(env);
        return agent.sendEmail(params);
      },
    }),
  } satisfies ToolSet;
}
