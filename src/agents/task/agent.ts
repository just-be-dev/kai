import { Agent, callable } from "agents";
import type { Env } from "../../types";

interface TaskRow {
  id: string;
  parent_id: string | null;
  description: string;
  context: string | null;
  status: string;
  priority: string;
  result: string | null;
  depth: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface LearningRow {
  id: string;
  task_id: string;
  content: string;
  created_at: string;
}

interface TaskWithContext extends TaskRow {
  children: TaskRow[];
  blockedBy: TaskRow[];
  blocks: TaskRow[];
  learnings: LearningRow[];
}

interface TreeNode extends TaskRow {
  children: TreeNode[];
}

export class TaskAgent extends Agent<Env> {
  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS tasks (
      id          TEXT PRIMARY KEY,
      parent_id   TEXT REFERENCES tasks(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      context     TEXT,
      status      TEXT NOT NULL DEFAULT 'pending',
      priority    TEXT DEFAULT 'medium',
      result      TEXT,
      depth       INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      started_at  TEXT,
      completed_at TEXT
    )`;

    this.sql`CREATE TABLE IF NOT EXISTS learnings (
      id         TEXT PRIMARY KEY,
      task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      content    TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`;

    this.sql`CREATE TABLE IF NOT EXISTS task_blocks (
      task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      blocker_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      PRIMARY KEY (task_id, blocker_id)
    )`;
  }

  @callable()
  async create(params: {
    description: string;
    context?: string;
    parentId?: string;
    priority?: string;
    blockedBy?: string[];
  }) {
    let depth = 0;
    if (params.parentId) {
      const parent = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${params.parentId}`[0];
      if (!parent) throw new Error(`Parent task ${params.parentId} not found`);
      depth = parent.depth + 1;
      if (depth > 2) throw new Error("Max depth is 2 (milestone → task → subtask)");
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.sql`INSERT INTO tasks (id, parent_id, description, context, priority, depth, created_at)
      VALUES (${id}, ${params.parentId ?? null}, ${params.description}, ${params.context ?? null}, ${params.priority ?? "medium"}, ${depth}, ${now})`;

    if (params.blockedBy) {
      for (const blockerId of params.blockedBy) {
        this.sql`INSERT INTO task_blocks (task_id, blocker_id) VALUES (${id}, ${blockerId})`;
      }
    }

    return this.get(id);
  }

  @callable()
  async get(id: string): Promise<TaskWithContext | null> {
    const rows = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`;
    const task = rows[0];
    if (!task) return null;

    const children = this.sql<TaskRow>`SELECT * FROM tasks WHERE parent_id = ${id} ORDER BY created_at`;
    const blockedBy = this.sql<TaskRow>`SELECT t.* FROM tasks t JOIN task_blocks tb ON t.id = tb.blocker_id WHERE tb.task_id = ${id}`;
    const blocks = this.sql<TaskRow>`SELECT t.* FROM tasks t JOIN task_blocks tb ON t.id = tb.task_id WHERE tb.blocker_id = ${id}`;
    const learnings = this.sql<LearningRow>`SELECT * FROM learnings WHERE task_id = ${id} ORDER BY created_at`;

    return { ...task, children, blockedBy, blocks, learnings };
  }

  @callable()
  async list(params?: {
    parentId?: string;
    ready?: boolean;
    completed?: boolean;
    depth?: number;
    type?: string;
  }) {
    let depth: number | undefined = params?.depth;
    if (params?.type) {
      const typeMap: Record<string, number> = { milestone: 0, task: 1, subtask: 2 };
      depth = typeMap[params.type];
    }

    if (params?.ready) {
      // Pending tasks with all blockers completed
      let tasks: TaskRow[];
      if (depth !== undefined) {
        tasks = this.sql<TaskRow>`
          SELECT t.* FROM tasks t
          WHERE t.status = 'pending'
          AND t.depth = ${depth}
          AND NOT EXISTS (
            SELECT 1 FROM task_blocks tb
            JOIN tasks blocker ON blocker.id = tb.blocker_id
            WHERE tb.task_id = t.id AND blocker.status != 'completed'
          )
          ORDER BY
            CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
            t.created_at ASC`;
      } else {
        tasks = this.sql<TaskRow>`
          SELECT t.* FROM tasks t
          WHERE t.status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM task_blocks tb
            JOIN tasks blocker ON blocker.id = tb.blocker_id
            WHERE tb.task_id = t.id AND blocker.status != 'completed'
          )
          ORDER BY
            CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
            t.created_at ASC`;
      }
      return tasks;
    }

    if (params?.completed) {
      if (depth !== undefined) {
        return this.sql<TaskRow>`SELECT * FROM tasks WHERE status = 'completed' AND depth = ${depth} ORDER BY completed_at DESC`;
      }
      return this.sql<TaskRow>`SELECT * FROM tasks WHERE status = 'completed' ORDER BY completed_at DESC`;
    }

    if (params?.parentId) {
      return this.sql<TaskRow>`SELECT * FROM tasks WHERE parent_id = ${params.parentId} ORDER BY created_at`;
    }

    if (depth !== undefined) {
      return this.sql<TaskRow>`SELECT * FROM tasks WHERE depth = ${depth} ORDER BY created_at`;
    }

    return this.sql<TaskRow>`SELECT * FROM tasks ORDER BY depth, created_at`;
  }

  @callable()
  async update(
    id: string,
    params: {
      description?: string;
      context?: string;
      priority?: string;
      parentId?: string;
    },
  ) {
    const existing = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!existing) throw new Error(`Task ${id} not found`);

    if (params.parentId !== undefined) {
      if (params.parentId === null) {
        // Moving to root — depth becomes 0
        // Check no children violate depth constraint
        const children = this.sql<TaskRow>`SELECT * FROM tasks WHERE parent_id = ${id}`;
        for (const child of children) {
          if (child.depth > 2) throw new Error("Moving to root would violate depth constraints");
        }
        this.sql`UPDATE tasks SET parent_id = NULL, depth = 0 WHERE id = ${id}`;
        // Update children depths recursively
        this.updateChildDepths(id, 0);
      } else {
        const parent = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${params.parentId}`[0];
        if (!parent) throw new Error(`Parent ${params.parentId} not found`);
        const newDepth = parent.depth + 1;
        if (newDepth > 2) throw new Error("Max depth is 2");
        this.sql`UPDATE tasks SET parent_id = ${params.parentId}, depth = ${newDepth} WHERE id = ${id}`;
        this.updateChildDepths(id, newDepth);
      }
    }

    if (params.description !== undefined) {
      this.sql`UPDATE tasks SET description = ${params.description} WHERE id = ${id}`;
    }
    if (params.context !== undefined) {
      this.sql`UPDATE tasks SET context = ${params.context} WHERE id = ${id}`;
    }
    if (params.priority !== undefined) {
      this.sql`UPDATE tasks SET priority = ${params.priority} WHERE id = ${id}`;
    }

    return this.get(id);
  }

  private updateChildDepths(parentId: string, parentDepth: number) {
    const children = this.sql<TaskRow>`SELECT * FROM tasks WHERE parent_id = ${parentId}`;
    for (const child of children) {
      const childDepth = parentDepth + 1;
      if (childDepth > 2) throw new Error("Depth constraint violated");
      this.sql`UPDATE tasks SET depth = ${childDepth} WHERE id = ${child.id}`;
      this.updateChildDepths(child.id, childDepth);
    }
  }

  @callable()
  async start(id: string) {
    const task = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!task) throw new Error(`Task ${id} not found`);
    const now = new Date().toISOString();
    this.sql`UPDATE tasks SET status = 'in_progress', started_at = ${now} WHERE id = ${id}`;
    return this.get(id);
  }

  @callable()
  async complete(
    id: string,
    params?: { result?: string; learnings?: string[] },
  ) {
    const task = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!task) throw new Error(`Task ${id} not found`);
    const now = new Date().toISOString();
    this.sql`UPDATE tasks SET status = 'completed', completed_at = ${now}, result = ${params?.result ?? null} WHERE id = ${id}`;

    if (params?.learnings) {
      for (const content of params.learnings) {
        const learningId = crypto.randomUUID();
        this.sql`INSERT INTO learnings (id, task_id, content, created_at) VALUES (${learningId}, ${id}, ${content}, ${now})`;

        // Bubble learnings to immediate parent
        if (task.parent_id) {
          const bubbleId = crypto.randomUUID();
          this.sql`INSERT INTO learnings (id, task_id, content, created_at) VALUES (${bubbleId}, ${task.parent_id}, ${content}, ${now})`;
        }
      }
    }

    return this.get(id);
  }

  @callable()
  async reopen(id: string) {
    const task = this.sql<TaskRow>`SELECT * FROM tasks WHERE id = ${id}`[0];
    if (!task) throw new Error(`Task ${id} not found`);
    this.sql`UPDATE tasks SET status = 'pending', completed_at = NULL, result = NULL WHERE id = ${id}`;
    return this.get(id);
  }

  @callable()
  async deleteTask(id: string) {
    this.sql`DELETE FROM tasks WHERE id = ${id}`;
    return { deleted: true, id };
  }

  @callable()
  async block(taskId: string, blockerId: string) {
    this.sql`INSERT OR IGNORE INTO task_blocks (task_id, blocker_id) VALUES (${taskId}, ${blockerId})`;
    return { taskId, blockerId, action: "blocked" };
  }

  @callable()
  async unblock(taskId: string, blockerId: string) {
    this.sql`DELETE FROM task_blocks WHERE task_id = ${taskId} AND blocker_id = ${blockerId}`;
    return { taskId, blockerId, action: "unblocked" };
  }

  @callable()
  async nextReady(milestoneId?: string) {
    if (milestoneId) {
      // Get all descendant IDs of this milestone
      const descendants = this.sql<{ id: string }>`
        WITH RECURSIVE tree AS (
          SELECT id FROM tasks WHERE parent_id = ${milestoneId}
          UNION ALL
          SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id
        )
        SELECT id FROM tree`;
      const ids = descendants.map((d) => d.id);
      if (ids.length === 0) return null;

      // Find ready tasks among descendants
      const allPending = this.sql<TaskRow>`
        SELECT t.* FROM tasks t
        WHERE t.status = 'pending'
        AND NOT EXISTS (
          SELECT 1 FROM task_blocks tb
          JOIN tasks blocker ON blocker.id = tb.blocker_id
          WHERE tb.task_id = t.id AND blocker.status != 'completed'
        )
        ORDER BY
          CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
          t.created_at ASC`;

      return allPending.find((t) => ids.includes(t.id)) ?? null;
    }

    const tasks = this.sql<TaskRow>`
      SELECT t.* FROM tasks t
      WHERE t.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM task_blocks tb
        JOIN tasks blocker ON blocker.id = tb.blocker_id
        WHERE tb.task_id = t.id AND blocker.status != 'completed'
      )
      ORDER BY
        CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
        t.created_at ASC
      LIMIT 1`;
    return tasks[0] ?? null;
  }

  @callable()
  async tree(rootId?: string): Promise<TreeNode[]> {
    let rows: TaskRow[];
    if (rootId) {
      rows = this.sql<TaskRow>`
        WITH RECURSIVE tree AS (
          SELECT * FROM tasks WHERE id = ${rootId}
          UNION ALL
          SELECT t.* FROM tasks t JOIN tree ON t.parent_id = tree.id
        )
        SELECT * FROM tree`;
    } else {
      rows = this.sql<TaskRow>`SELECT * FROM tasks ORDER BY depth, created_at`;
    }

    return buildTree(rows, rootId ?? null);
  }

  @callable()
  async search(query: string) {
    const pattern = `%${query}%`;
    return this.sql<TaskRow>`
      SELECT * FROM tasks
      WHERE description LIKE ${pattern}
        OR context LIKE ${pattern}
        OR result LIKE ${pattern}
      ORDER BY created_at DESC`;
  }

  @callable()
  async progress(rootId?: string) {
    let rows: TaskRow[];
    if (rootId) {
      rows = this.sql<TaskRow>`
        WITH RECURSIVE tree AS (
          SELECT * FROM tasks WHERE id = ${rootId}
          UNION ALL
          SELECT t.* FROM tasks t JOIN tree ON t.parent_id = tree.id
        )
        SELECT * FROM tree`;
    } else {
      rows = this.sql<TaskRow>`SELECT * FROM tasks`;
    }

    const total = rows.length;
    const completed = rows.filter((r) => r.status === "completed").length;
    const inProgress = rows.filter((r) => r.status === "in_progress").length;
    const pending = rows.filter((r) => r.status === "pending").length;

    // Count blocked: pending + has incomplete blockers
    const blockedIds = new Set<string>();
    for (const row of rows) {
      if (row.status !== "pending") continue;
      const blockers = this.sql<{ blocker_id: string; status: string }>`
        SELECT tb.blocker_id, t.status FROM task_blocks tb
        JOIN tasks t ON t.id = tb.blocker_id
        WHERE tb.task_id = ${row.id} AND t.status != 'completed'`;
      if (blockers.length > 0) blockedIds.add(row.id);
    }

    return {
      total,
      completed,
      in_progress: inProgress,
      ready: pending - blockedIds.size,
      blocked: blockedIds.size,
    };
  }

  @callable()
  async listLearnings(taskId: string) {
    return this.sql<LearningRow>`SELECT * FROM learnings WHERE task_id = ${taskId} ORDER BY created_at`;
  }
}

function buildTree(rows: TaskRow[], rootId: string | null): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  for (const row of rows) {
    byId.set(row.id, { ...row, children: [] });
  }

  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    if (rootId && node.id === rootId) {
      roots.push(node);
    } else if (!rootId && node.parent_id === null) {
      roots.push(node);
    } else if (node.parent_id && byId.has(node.parent_id)) {
      byId.get(node.parent_id)!.children.push(node);
    }
  }

  return roots;
}
