import { AIChatAgent } from "@cloudflare/ai-chat";
import { createWorkersAI } from "workers-ai-provider";
import {
  streamText,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type StreamTextOnFinishCallback,
  type ToolSet,
  stepCountIs,
} from "ai";
import type { Env } from "../../types";
import { getTools } from "./tools";

const SYSTEM_PROMPT = `You are Kai, a personal assistant with access to email, calendar, and task management.

You help your user by:
- Reading and sending emails via Fastmail (JMAP)
- Checking calendars and creating events via Fastmail (CalDAV)
- Managing hierarchical tasks (milestones → tasks → subtasks) with learnings

When using tools, be concise in reporting results. Summarize email subjects and senders, calendar events with times, and task statuses clearly.

For tasks, you support a 3-level hierarchy:
- **Milestones** (top level) — big goals
- **Tasks** (under milestones) — actionable items
- **Subtasks** (under tasks) — granular steps

Tasks can block other tasks. When completing tasks, record learnings that bubble up to parent tasks.

Always be helpful, concise, and proactive. If the user asks what to work on, use next_ready_task to find the highest-priority unblocked item.`;

export class OrchestratorAgent extends AIChatAgent<Env> {
  async onChatMessage(
    onFinish: StreamTextOnFinishCallback<ToolSet>,
    options?: { abortSignal?: AbortSignal },
  ) {
    const workersai = createWorkersAI({ binding: this.env.AI });
    const tools = getTools(this.env);

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        const result = streamText({
          model: workersai("@cf/meta/llama-3.3-70b-instruct-fp8-fast" as any),
          system: SYSTEM_PROMPT,
          messages: await convertToModelMessages(this.messages),
          tools,
          onFinish: onFinish as unknown as StreamTextOnFinishCallback<
            typeof tools
          >,
          stopWhen: stepCountIs(5),
          abortSignal: options?.abortSignal,
        });
        writer.merge(result.toUIMessageStream());
      },
    });

    return createUIMessageStreamResponse({ stream });
  }
}
