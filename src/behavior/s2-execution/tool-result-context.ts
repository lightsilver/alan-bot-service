export interface StructuredToolResultContext {
  tool_family: string;
  source: 'tool_result' | 'synthetic_debug' | 'override';
  status: 'success' | 'absent' | 'failed';
  goal_alignment?: string | null;
  user_visible: boolean;
  result_summary: string;
  provenance_label?: string | null;
}

export function compactStructuredToolResultContext(
  context: StructuredToolResultContext,
): string {
  return JSON.stringify({
    tool_family: context.tool_family,
    source: context.source,
    status: context.status,
    goal_alignment: context.goal_alignment ?? null,
    user_visible: context.user_visible,
    result_summary: context.result_summary,
    provenance_label: context.provenance_label ?? null,
  });
}
