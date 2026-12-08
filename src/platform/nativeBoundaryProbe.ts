import {GitHubError} from '../core/githubTransport';

const ceiling = 64 * 1024;
type Mutation = 'set' | 'remove';
export type ReceiveResult = {kind: 'complete'; bytes: number} | {kind: 'limit'};

/** Native scalars are checked at runtime; no URL, headers, values, or keys cross this bridge. */
export interface NativeBoundaryModule {
  probeReceive(limit: number, first: number, second: number): Promise<unknown>;
  probeMutation(operation: Mutation): Promise<unknown>;
}

export function createNativeBoundaryProbe(module: NativeBoundaryModule | null) {
  return {
    async receive(limit: number, first: number, second: number): Promise<ReceiveResult> {
      if (!module) throw new GitHubError('unsupported');
      if (![limit, first, second].every(n => Number.isSafeInteger(n) && n >= 0 && n <= ceiling)) throw new GitHubError('invalid');
      let result: unknown;
      try { result = await module.probeReceive(limit, first, second); }
      catch { throw new GitHubError('invalid-response'); }
      const expected = first + second <= limit ? first + second : -1;
      if (result !== expected) throw new GitHubError('invalid-response');
      return result === -1 ? {kind: 'limit'} : {kind: 'complete', bytes: expected};
    },
    async mutate(operation: Mutation): Promise<void> {
      if (!module) throw new GitHubError('unsupported');
      if (operation !== 'set' && operation !== 'remove') throw new GitHubError('invalid');
      try { if (await module.probeMutation(operation) === true) return; }
      catch { /* do not expose native diagnostics */ }
      throw new GitHubError('storage');
    },
  };
}
