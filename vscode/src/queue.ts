// One -Validate at a time. A request during a run gets the next run (the files may have changed since the running
// one started); requests while one waits share it, and a full request makes it full, so a caller that asked for
// the full check never gets a -NoBuild result. No vscode import: unit-tested on its own.
export class ValidateQueue<T> {
  private running: Promise<T> | undefined;
  private next: { full: boolean; promise: Promise<T> } | undefined;

  constructor(private readonly run: (full: boolean) => Promise<T>) {}

  request(full: boolean): Promise<T> {
    if (!this.running) return this.start(full);
    if (this.next) {
      this.next.full ||= full;
      return this.next.promise;
    }
    const waiting = this.running;
    const next: { full: boolean; promise: Promise<T> } = { full, promise: undefined as unknown as Promise<T> };
    next.promise = waiting
      .catch(() => undefined)
      .then(() => {
        this.next = undefined;
        return this.start(next.full);
      });
    this.next = next;
    return next.promise;
  }

  private start(full: boolean): Promise<T> {
    const p = this.run(full).finally(() => {
      if (this.running === p) this.running = undefined;
    });
    this.running = p;
    return p;
  }
}
