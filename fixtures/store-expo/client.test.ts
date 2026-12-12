import { expect, test } from 'bun:test';
import { FixtureClient } from './client';
import type { Command } from './wire';

type Call = [op: number, generation: number, ticket?: number];

// One actual JVM owner generates each transcript. This relay stands in only for JSI delivery.
function relay(calls: Call[]) {
  const env = process.env;
  const classpath = `${env.OWNER_JAR}:${env.KOTLIN_TOOLS}/kotlin-stdlib-2.2.0.jar`;
  const input = calls.map(([op, generation, ticket = 0]) => [op, 11, 21, generation, ticket].join(' '));
  const proc = Bun.spawnSync([`${env.JAVA_HOME}/bin/java`, '-cp', classpath,
    'expo.modules.naikanstorefixture.OwnerProbeKt', 'pipe'], { stdin: new TextEncoder().encode(input.join('\n') + '\n') });
  expect(proc.exitCode).toBe(0);
  const responses: unknown[] = proc.stdout.toString().trim().split('\n').map((line) => JSON.parse(line));
  expect(responses).toHaveLength(calls.length);
  let i = 0;
  const command: Command = (...args) => {
    // A swallowed port error cannot hide an unexpected invocation from the test.
    seen.push(args.join(' '));
    return responses[i++];
  };
  const seen: string[] = [];
  return { client: new FixtureClient(command), verify: () => expect(seen).toEqual(input), responses };
}

function hold() {
  let release!: () => void;
  let signal!: () => void;
  const reached = new Promise<void>((resolve) => { signal = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return { reached, release, pause: () => { signal(); return gate; } };
}

const hasJvm = Boolean(process.env.JAVA_HOME && process.env.KOTLIN_TOOLS && process.env.OWNER_JAR);

for (const kind of ['read', 'save'] as const) {
  for (const mode of ['lock', 'revoke'] as const) {
    test.skipIf(!hasJvm)(`does not adopt a native ${kind} response delivered before ${mode}`, async () => {
      const revoked = mode === 'revoke';
      const { client, verify, responses } = relay([[1, 0], [3, 1], [4, 1, 1], [kind === 'read' ? 2 : 3, 1], [4, 1, 2],
        [revoked ? 6 : 5, 1], ...(revoked ? [[7, 1] as Call] : []), [1, 0], [2, 2], [4, 2, 3]]);
      expect(responses[4]).toEqual(kind === 'read' ? [3, 11, 21, 1, 2, 73] : [4, 11, 21, 1, 2, 0]);
      expect(client.grant()).toBe(true);
      expect(await client.run('save')).toBe('saved');
      const pause = hold();
      const delayed = client.run(kind, pause.pause);
      await pause.reached;
      expect(await client.run('read')).toBe('denied');
      if (revoked) {
        expect(client.revoke()).toBe(true);
        expect(client.grant()).toBe(false);
        expect(client.retry()).toBe(true);
        expect(client.retry()).toBe(false);
      } else {
        expect(client.lock()).toBe(true);
      }
      expect(client.grant()).toBe(true);
      pause.release();
      expect(await delayed).toBe('denied');
      expect(await client.run('read')).toBe(revoked ? 'missing' : 'body');
      verify();
    });
  }
}

test('malformed clear acknowledgement stays closed and exact retry goes directly to native', () => {
  const calls: number[][] = [];
  const client = new FixtureClient((...args) => {
    calls.push(args);
    if (args[0] === 1) return [1, 11, 21, 1, 0, 0];
    if (args[0] === 6) return [7, 11, 21, 1, 0, 0];
    return calls.length === 3 ? [8, 11, 22, 1, 0, 0] : [8, 11, 21, 1, 0, 0];
  });
  expect(client.grant()).toBe(true);
  expect(client.revoke()).toBe(true);
  expect(client.retry()).toBe(false);
  expect(client.grant()).toBe(false);
  expect(client.retry()).toBe(true);
  expect(calls).toEqual([[1, 11, 21, 0, 0], [6, 11, 21, 1, 0], [7, 11, 21, 1, 0], [7, 11, 21, 1, 0]]);
});
