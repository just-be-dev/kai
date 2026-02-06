import { tool, type ToolSet } from "ai";
import { z } from "zod/v3";
import { getAgentByName } from "agents";
import type { Env } from "../../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- DO RPC stubs are untyped at namespace level
async function getCalendarAgent(env: Env): Promise<any> {
  return getAgentByName(env.CALENDAR_AGENT as any, "default");
}

export function createCalendarTools(env: Env) {
  return {
    list_calendars: tool({
      description: "List all calendars",
      inputSchema: z.object({}),
      execute: async () => {
        const agent = await getCalendarAgent(env);
        return agent.listCalendars();
      },
    }),

    list_events: tool({
      description: "List calendar events in a date range",
      inputSchema: z.object({
        calendarUrl: z.string().describe("Calendar URL"),
        start: z.string().describe("Start date (ISO 8601)"),
        end: z.string().describe("End date (ISO 8601)"),
      }),
      execute: async ({ calendarUrl, start, end }) => {
        const agent = await getCalendarAgent(env);
        return agent.getEvents(calendarUrl, start, end);
      },
    }),

    create_event: tool({
      description: "Create a calendar event",
      inputSchema: z.object({
        calendarUrl: z.string().describe("Calendar URL to create event in"),
        summary: z.string().describe("Event title"),
        description: z.string().optional().describe("Event description"),
        start: z.string().describe("Start time (ISO 8601)"),
        end: z.string().describe("End time (ISO 8601)"),
        location: z.string().optional().describe("Event location"),
      }),
      execute: async (params) => {
        const agent = await getCalendarAgent(env);
        return agent.createEvent(params);
      },
    }),
  } satisfies ToolSet;
}
