// One run of the kit that may change something at a time: a plan's start, the interactive runs (dry run, check,
// start, remove, add or remove a resource, a new project), Generate and Prepare answers share this. No vscode
// import.
export class RunLock {
  private held: { label: string; env: string } | undefined;
  private readonly listeners = new Set<() => void>();

  get holder(): { label: string; env: string } | undefined {
    return this.held;
  }

  take(label: string, env: string): boolean {
    if (this.held) return false;
    this.held = { label, env };
    this.changed();
    return true;
  }

  release(): void {
    if (!this.held) return;
    this.held = undefined;
    this.changed();
  }

  // Called after each take and release (the plan pages render again; one waiting for the run reads its plan).
  onChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private changed(): void {
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch {
        // a listener's error is its own
      }
    }
  }
}
