import { tool, type ToolSet } from "ai";
import { z } from "zod/v3";
import { getAgentByName } from "agents";
import type { Env } from "../../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- DO RPC stubs are untyped at namespace level
async function getTaskAgent(env: Env): Promise<any> {
  return getAgentByName(env.TASK_AGENT as any, "default");
}

export function createTaskTools(env: Env) {
  return {
    create_milestone: tool({
      description: "Create a top-level milestone (depth 0)",
      inputSchema: z.object({
        description: z.string().describe("Milestone description"),
        context: z.string().optional().describe("Additional context"),
        priority: z.enum(["low", "medium", "high", "critical"]).optional(),
      }),
      execute: async (params) => {
        const agent = await getTaskAgent(env);
        return agent.create({ ...params });
      },
    }),

    create_task: tool({
      description: "Create a task under a milestone (depth 1)",
      inputSchema: z.object({
        description: z.string().describe("Task description"),
        milestoneId: z.string().describe("Parent milestone ID"),
        context: z.string().optional(),
        priority: z.enum(["low", "medium", "high", "critical"]).optional(),
        blockedBy: z.array(z.string()).optional().describe("IDs of blocking tasks"),
      }),
      execute: async ({ milestoneId, ...rest }) => {
        const agent = await getTaskAgent(env);
        return agent.create({ ...rest, parentId: milestoneId });
      },
    }),

    create_subtask: tool({
      description: "Create a subtask under a task (depth 2, max depth)",
      inputSchema: z.object({
        description: z.string().describe("Subtask description"),
        taskId: z.string().describe("Parent task ID"),
        context: z.string().optional(),
        priority: z.enum(["low", "medium", "high", "critical"]).optional(),
        blockedBy: z.array(z.string()).optional(),
      }),
      execute: async ({ taskId, ...rest }) => {
        const agent = await getTaskAgent(env);
        return agent.create({ ...rest, parentId: taskId });
      },
    }),

    list_tasks: tool({
      description: "List tasks with optional filters",
      inputSchema: z.object({
        type: z.enum(["milestone", "task", "subtask"]).optional().describe("Filter by type"),
        ready: z.boolean().optional().describe("Only show ready (unblocked pending) tasks"),
        completed: z.boolean().optional().describe("Only show completed tasks"),
        parentId: z.string().optional().describe("Filter by parent ID"),
      }),
      execute: async (params) => {
        const agent = await getTaskAgent(env);
        return agent.list(params);
      },
    }),

    get_task: tool({
      description: "Get a task with its children, blockers, and learnings",
      inputSchema: z.object({
        id: z.string().describe("Task ID"),
      }),
      execute: async ({ id }) => {
        const agent = await getTaskAgent(env);
        return agent.get(id);
      },
    }),

    start_task: tool({
      description: "Mark a task as in progress",
      inputSchema: z.object({
        id: z.string().describe("Task ID"),
      }),
      execute: async ({ id }) => {
        const agent = await getTaskAgent(env);
        return agent.start(id);
      },
    }),

    complete_task: tool({
      description: "Complete a task with optional result and learnings",
      inputSchema: z.object({
        id: z.string().describe("Task ID"),
        result: z.string().optional().describe("Outcome description"),
        learnings: z.array(z.string()).optional().describe("Learnings from completing this task"),
      }),
      execute: async ({ id, ...rest }) => {
        const agent = await getTaskAgent(env);
        return agent.complete(id, rest);
      },
    }),

    reopen_task: tool({
      description: "Reopen a completed task",
      inputSchema: z.object({
        id: z.string().describe("Task ID"),
      }),
      execute: async ({ id }) => {
        const agent = await getTaskAgent(env);
        return agent.reopen(id);
      },
    }),

    delete_task: tool({
      description: "Delete a task and its children",
      inputSchema: z.object({
        id: z.string().describe("Task ID"),
      }),
      execute: async ({ id }) => {
        const agent = await getTaskAgent(env);
        return agent.deleteTask(id);
      },
    }),

    block_task: tool({
      description: "Mark a task as blocked by another task",
      inputSchema: z.object({
        taskId: z.string().describe("Task that is blocked"),
        blockerId: z.string().describe("Task that is blocking"),
      }),
      execute: async ({ taskId, blockerId }) => {
        const agent = await getTaskAgent(env);
        return agent.block(taskId, blockerId);
      },
    }),

    unblock_task: tool({
      description: "Remove a blocking relationship",
      inputSchema: z.object({
        taskId: z.string().describe("Task that was blocked"),
        blockerId: z.string().describe("Task that was blocking"),
      }),
      execute: async ({ taskId, blockerId }) => {
        const agent = await getTaskAgent(env);
        return agent.unblock(taskId, blockerId);
      },
    }),

    next_ready_task: tool({
      description: "Find the highest-priority unblocked pending task",
      inputSchema: z.object({
        milestoneId: z.string().optional().describe("Scope to a specific milestone"),
      }),
      execute: async ({ milestoneId }) => {
        const agent = await getTaskAgent(env);
        return agent.nextReady(milestoneId);
      },
    }),

    task_tree: tool({
      description: "Show full task hierarchy as a tree",
      inputSchema: z.object({
        rootId: z.string().optional().describe("Root task ID (omit for all milestones)"),
      }),
      execute: async ({ rootId }) => {
        const agent = await getTaskAgent(env);
        return agent.tree(rootId);
      },
    }),

    task_progress: tool({
      description: "Show completion statistics",
      inputSchema: z.object({
        rootId: z.string().optional().describe("Scope to a specific root task"),
      }),
      execute: async ({ rootId }) => {
        const agent = await getTaskAgent(env);
        return agent.progress(rootId);
      },
    }),

    search_tasks: tool({
      description: "Search tasks by text",
      inputSchema: z.object({
        query: z.string().describe("Search query"),
      }),
      execute: async ({ query }) => {
        const agent = await getTaskAgent(env);
        return agent.search(query);
      },
    }),
  } satisfies ToolSet;
}
