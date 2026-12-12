export const scope = { account: 11, repo: 21 } as const;
const maxId = 65_535;
export type Expectation = { account: number; repo: number; generation?: number; ticket?: number };
export type Receipt = { status: number; account: number; repo: number; generation: number; ticket: number; value: number };
export type Command = (op: number, account: number, repo: number, generation: number, ticket: number) => unknown;

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

export function decode(raw: unknown, want: Expectation): Receipt | null {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const [status, account, repo, generation, ticket, value]: unknown[] = raw;
  if (!integer(status, 1, 8) || account !== scope.account || repo !== scope.repo ||
    account !== want.account || repo !== want.repo || !integer(generation, 1, maxId) ||
    (want.generation !== undefined && generation !== want.generation) ||
    !integer(ticket, status >= 2 && status <= 5 ? 1 : 0, status >= 2 && status <= 5 ? maxId : 0) ||
    (want.ticket !== undefined && ticket !== want.ticket) || (status === 3 ? value !== 73 : value !== 0)) return null;
  return { status, account, repo, generation, ticket, value: status === 3 ? 73 : 0 };
}
