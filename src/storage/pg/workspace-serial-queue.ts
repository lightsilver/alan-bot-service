export class WorkspaceSerialQueue {
  private pending = new Map<string, Promise<void>>();

  async run<T>(workspaceKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(workspaceKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => current);
    this.pending.set(workspaceKey, queued);

    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.pending.get(workspaceKey) === queued) {
        this.pending.delete(workspaceKey);
      }
    }
  }
}
