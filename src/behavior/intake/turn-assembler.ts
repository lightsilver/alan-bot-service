export interface UserTurnFragment {
  type: 'user_message' | 'direct_message';
  content: string;
  timestamp: string;
}

export interface MergedUserTurn {
  trigger: 'user_message' | 'direct_message';
  first_arrival_at: string;
  last_arrival_at: string;
  fragments: UserTurnFragment[];
  merged_content: string;
}

export function mergeUserTurnBatch(batch: UserTurnFragment[]): MergedUserTurn {
  if (batch.length === 0) {
    throw new Error('mergeUserTurnBatch requires at least one fragment');
  }

  const trigger = batch[0].type;
  const mergedContent = batch.map((item) => item.content.trim()).filter(Boolean).join('\n');

  return {
    trigger,
    first_arrival_at: batch[0].timestamp,
    last_arrival_at: batch[batch.length - 1].timestamp,
    fragments: [...batch],
    merged_content: mergedContent,
  };
}
