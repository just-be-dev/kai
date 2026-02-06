import { routeAgentRequest } from "agents";
import type { Env } from "./types";

export { OrchestratorAgent } from "./agents/orchestrator";
export { EmailAgent } from "./agents/email";
export { CalendarAgent } from "./agents/calendar";
export { TaskAgent } from "./agents/task";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await routeAgentRequest(request, env);
    if (response) return response;
    return env.ASSETS.fetch(request);
  },
};
