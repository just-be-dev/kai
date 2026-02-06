import { createEmailTools } from "../email/tools";
import { createCalendarTools } from "../calendar/tools";
import { createTaskTools } from "../task/tools";
import type { Env } from "../../types";

export function getTools(env: Env) {
  return {
    ...createEmailTools(env),
    ...createCalendarTools(env),
    ...createTaskTools(env),
  };
}
