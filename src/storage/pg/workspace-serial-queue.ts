export class WorkspaceSerialQueue {
  private pending = new Map<string, Promise<void>>();

  async run<T>(executionScopeKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(executionScopeKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => current);
    this.pending.set(executionScopeKey, queued);

    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.pending.get(executionScopeKey) === queued) {
        this.pending.delete(executionScopeKey);
      }
    }
  }
}
