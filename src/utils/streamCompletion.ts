/** Keep answer text and transport state separate, including on EOF-only servers. */
export type StreamIssue =
  "limit" | "filtered" | "interrupted" | "unconfirmed" | "cancelled" | "upload";
export type StreamReporter = (issue: StreamIssue) => void;
export function trackStreamCompletion(report?: StreamReporter) {
  let terminal = false;
  let issue: StreamIssue | undefined;
  return {
    done() {
      terminal = true;
    },
    malformed() {
      issue ??= "interrupted";
    },
    observe(value: unknown, whole = false) {
      if (!value || typeof value !== "object") {
        issue ??= "interrupted";
        return;
      }
      type Output = { status?: string; content?: { type?: string }[] };
      const row = value as {
        type?: string;
        error?: unknown;
        choices?: {
          finish_reason?: string | null;
          message?: { refusal?: unknown };
          delta?: { refusal?: unknown };
        }[];
        output?: Output[];
        status?: string;
        response?: {
          output?: Output[];
          status?: string;
          error?: unknown;
          incomplete_details?: { reason?: string };
        };
        stop_reason?: string;
        delta?: { stop_reason?: string };
        incomplete_details?: { reason?: string };
      };
      const status = row.response?.status ?? row.status;
      const choices = row.choices?.[0];
      const output = row.response?.output ?? row.output;
      const incomplete =
        row.response?.incomplete_details ?? row.incomplete_details;
      if (whole) {
        terminal = true;
        if (
          choices?.finish_reason === null ||
          row.stop_reason === null ||
          status === "in_progress" ||
          status === "queued"
        )
          issue ??= "unconfirmed";
      }
      if (
        choices?.message?.refusal ||
        choices?.delta?.refusal ||
        row.type?.startsWith("response.refusal.") ||
        (Array.isArray(output) &&
          output.some(
            (o) =>
              Array.isArray(o?.content) &&
              o.content.some((x) => x?.type === "refusal"),
          ))
      )
        issue = "filtered";
      if (
        incomplete ||
        (Array.isArray(output) &&
          output.some(
            (o) =>
              o?.status === "incomplete" ||
              o?.status === "failed" ||
              o?.status === "cancelled",
          ))
      )
        issue ??= "interrupted";
      const reason =
        row.choices?.[0]?.finish_reason ||
        row.delta?.stop_reason ||
        row.stop_reason ||
        row.response?.incomplete_details?.reason ||
        row.incomplete_details?.reason;
      if (
        reason ||
        row.type === "response.completed" ||
        row.type === "message_stop" ||
        status === "completed"
      )
        terminal = true;
      if (
        reason === "length" ||
        reason === "max_tokens" ||
        reason === "max_output_tokens" ||
        reason === "model_context_window_exceeded"
      )
        issue = "limit";
      else if (reason === "content_filter" || reason === "refusal")
        issue = "filtered";
      else if (
        row.error ||
        row.response?.error ||
        row.type === "error" ||
        row.type === "response.failed" ||
        row.type === "response.cancelled" ||
        row.type === "response.error" ||
        row.type === "response.incomplete" ||
        reason === "error" ||
        status === "failed" ||
        status === "incomplete" ||
        status === "cancelled"
      )
        issue ??= "interrupted";
    },
    finish(text: string) {
      if (issue) report?.(issue);
      else if (!terminal && text) report?.("unconfirmed");
      return text;
    },
  };
}
