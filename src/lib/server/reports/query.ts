import "server-only";
import { errorLabel, indexRequired } from "../observability";

export type ReportError =
  "session" | "limit" | "unavailable" | "incomplete" | "index" | "campaign";
export type Result<T> = { error: ReportError } | { data: T; at: number };
export async function reportQuery<T>(
  allowed: () => Promise<unknown>,
  read: () => Promise<Result<T>>,
): Promise<Result<T>> {
  if (!(await allowed())) return { error: "session" };
  try {
    return await read();
  } catch (error) {
    console.error("[staff.report]", { cause: errorLabel(error) });
    return { error: indexRequired(error) ? "index" : "unavailable" };
  }
}
