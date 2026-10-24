/** Serialize cloud writes and preserve the newest unsaved draft in memory.
 * Never persists project content to browser storage. The server revision guards
 * against a second tab/device silently overwriting edits.
 */
export type CloudSaveState = "saved" | "unsaved" | "saving" | "error";

export class CloudWriteQueue {
  private revisions = new Map<string, string>();
  private pending = new Map<string, object>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failure: unknown = null;

  constructor(
    private readonly send: (id: string, draft: object, revision: string) => Promise<{ revision: string }>,
    private readonly notify: (state: CloudSaveState, failure?: unknown) => void,
    private readonly delayMs = 650
  ) {}

  register(id: string, revision: string): void {
    if (!/^[0-9a-f]{64}$/i.test(revision)) throw new Error("Сервер не вернул версию проекта.");
    this.revisions.set(id, revision);
  }

  revision(id: string): string | undefined { return this.revisions.get(id); }

  enqueue(id: string, draft: object): void {
    if (!this.revisions.has(id)) throw new Error("Проект ещё не загружен из облака.");
    this.pending.set(id, draft);
    this.failure = null;
    this.notify("unsaved");
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush().catch(() => undefined); }, this.delayMs);
  }

  hasUnsaved(): boolean { return this.pending.size > 0 || this.running !== null; }

  async flush(): Promise<void> {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    if (this.running) {
      await this.running;
      if (this.pending.size) await this.flush();
      return;
    }
    if (!this.pending.size) {
      if (this.failure) throw this.failure;
      return;
    }
    this.notify("saving");
    const work = async (): Promise<void> => {
      while (this.pending.size) {
        const first = this.pending.entries().next().value as [string, object];
        const [id, draft] = first;
        this.pending.delete(id);
        const revision = this.revisions.get(id);
        if (!revision) throw new Error("Версия облачного проекта неизвестна.");
        try {
          const saved = await this.send(id, draft, revision);
          this.register(id, saved.revision);
        } catch (cause) {
          // If a newer edit arrived during the request, keep that edit.
          if (!this.pending.has(id)) this.pending.set(id, draft);
          throw cause;
        }
      }
    };
    const promise = work();
    this.running = promise;
    try {
      await promise;
      this.failure = null;
      this.notify("saved");
    } catch (cause) {
      this.failure = cause;
      this.notify("error", cause);
      throw cause;
    } finally {
      this.running = null;
      // A newer edit might have scheduled a timer while the first request
      // was running. If the queue drained it already, don't leave a hanging
      // retry timer that keeps Node tests (or browser resources) alive.
      if (!this.pending.size && this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    }
  }

  remove(id: string): void {
    this.pending.delete(id);
    this.revisions.delete(id);
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending.clear();
    this.revisions.clear();
    this.failure = null;
    this.notify("saved");
  }
}
