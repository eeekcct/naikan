import { decode, scope, type Command, type Receipt } from './wire';

type Outcome = 'body' | 'missing' | 'saved' | 'denied';

export class FixtureClient {
  private active: number | null = null;
  private lastGrant = 0;
  private pending: number | null = null;
  private running = false;

  constructor(private readonly command: Command) {}

  grant(): boolean {
    if (this.active !== null || this.pending !== null) return false;
    const reply = this.call(1, 0);
    if (reply?.status !== 1 || reply.generation <= this.lastGrant) return false;
    this.active = this.lastGrant = reply.generation;
    return true;
  }

  lock(): boolean {
    const epoch = this.active;
    this.active = null;
    return epoch !== null && this.call(5, epoch)?.status === 6;
  }

  revoke(): boolean {
    const epoch = this.active;
    if (epoch === null) return false;
    this.active = null;
    this.pending = epoch; // a lost or malformed reply is not a completed purge
    return this.call(6, epoch)?.status === 7;
  }

  retry(): boolean {
    if (this.pending === null || this.call(7, this.pending)?.status !== 8) return false;
    this.pending = null;
    return true;
  }

  // The optional pause is a host-only seam just before adopting the returned native receipt.
  async run(kind: 'read' | 'save', pauseAfterNative?: () => Promise<void>): Promise<Outcome> {
    const epoch = this.active;
    if (epoch === null || this.running) return 'denied';
    this.running = true;
    try {
      const stage = this.call(kind === 'read' ? 2 : 3, epoch);
      if (stage?.status !== 2) {
        this.lock(); // do not leave a possibly issued ticket available after malformed wire data
        return 'denied';
      }
      const reply = this.call(4, epoch, stage.ticket);
      if (pauseAfterNative) await pauseAfterNative();
      if (this.active !== epoch) return 'denied';
      if (kind === 'save' && reply?.status === 4) return 'saved';
      if (kind === 'read' && reply?.status === 3) return 'body';
      if (kind === 'read' && reply?.status === 5) return 'missing';
      return 'denied';
    } finally {
      this.running = false;
    }
  }

  private call(op: number, epoch: number, ticket = 0): Receipt | null {
    try {
      return decode(this.command(op, scope.account, scope.repo, epoch, ticket), {
        ...scope,
        generation: op === 1 ? undefined : epoch,
        ticket: op === 2 || op === 3 ? undefined : ticket,
      });
    } catch {
      return null;
    }
  }
}
