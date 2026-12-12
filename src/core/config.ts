import contract from '../../schema/naikan-config.v1.schema.json';
import { decodeUtf8, scanJson } from './config-input';

export type ViewKind = 'markdown' | 'text' | 'image' | 'table';
export type Shelf = 'fiction' | 'technical';
export type NavigationRoute = 'home' | 'explore' | 'bookshelf' | 'search';
type Named = { id: string; label: string };
export type Category = Named & { include: string[] };
export type View = { include: string[]; kind: ViewKind };
export type Metadata = { path: string; title?: string; tags?: string[] };
export type Chapter = Named & { path: string };
export type Edition = Named & { chapters: Chapter[] };
export type Work = Named & { shelf: Shelf; editions: Edition[] };
export type Config = {
  version: 1;
  home?: { sections: string[] };
  navigation?: { order: NavigationRoute[] };
  categories: Category[];
  views: View[];
  search: { include: string[]; exclude: string[]; headings?: string[]; metadata: Metadata[] };
  bookshelf: Work[];
};

const defaults = (): Config => ({ version: 1, categories: [], views: [], search: { include: ['**'], exclude: [], metadata: [] }, bookshelf: [] });
const routes: readonly NavigationRoute[] = ['home', 'explore', 'bookshelf', 'search'];
export type ConfigFailure = 'size' | 'utf8' | 'json' | 'duplicate-key' | 'schema' | 'duplicate-reference';
export type ConfigResult = { status: 'valid' | 'absent'; reason?: undefined; config: Config } |
  { status: 'invalid'; reason: ConfigFailure; config: Config };

// Consume only the keyword subset present in the pinned bundle. No schema from
// repository input is ever interpreted or resolved.
type Rule = {
  $ref?: string; type?: string; const?: number; enum?: readonly string[]; pattern?: string; maxLength?: number;
  properties?: Record<string, Rule>; required?: string[]; additionalProperties?: boolean; items?: Rule;
  maxItems?: number; minItems?: number; uniqueItems?: boolean;
};
const bundled: Rule & { $defs: Record<string, Rule> } = contract;
const regexes = new Map<string, RegExp>();
export function isConfigId(value: unknown): value is string {
  return typeof value === 'string' && matchesRule(value, bundled.$defs.id);
}
function matchesRule(value: unknown, rule: Rule): boolean {
  if (rule.$ref) return matchesRule(value, bundled.$defs[rule.$ref.slice('#/$defs/'.length)]);
  if (rule.enum && !rule.enum.some(option => option === value)) return false;
  if (rule.const !== undefined && value !== rule.const) return false;
  if (rule.type === 'integer') return Number.isInteger(value);
  if (rule.type === 'string') {
    if (typeof value !== 'string') return false;
    if (rule.maxLength !== undefined && [...value].length > rule.maxLength) return false;
    if (rule.pattern !== undefined) {
      let regex = regexes.get(rule.pattern);
      if (!regex) { regex = new RegExp(rule.pattern, 'u'); regexes.set(rule.pattern, regex); }
      if (!regex.test(value)) return false;
    }
  }
  if (rule.type === 'array') {
    if (!Array.isArray(value) || value.length < (rule.minItems ?? 0) || value.length > (rule.maxItems ?? Infinity)) return false;
    // In this bundle uniqueItems is used only for arrays of scalar strings.
    if (rule.uniqueItems && new Set(value).size !== value.length) return false;
    if (rule.items && !value.every(item => matchesRule(item, rule.items!))) return false;
  }
  if (rule.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const has = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
    if (rule.required?.some(key => !has(value, key))) return false;
    for (const [key, item] of Object.entries(value)) {
      if (!rule.properties || !has(rule.properties, key)) {
        if (rule.additionalProperties === false) return false;
      } else if (!matchesRule(item, rule.properties[key])) return false;
    }
  }
  return true;
}

export function isConfigPath(path: string): boolean {
  return matchesRule(path, bundled.$defs.path);
}

export function parseConfig(bytes?: Uint8Array): ConfigResult {
  if (bytes === undefined) return { status: 'absent', config: defaults() };
  const invalid = (reason: ConfigFailure): ConfigResult => ({ status: 'invalid', reason, config: defaults() });
  if (bytes.length > 64 * 1024) return invalid('size');
  const source = decodeUtf8(bytes);
  if (source === undefined) return invalid('utf8');
  const error = scanJson(source);
  if (error) return invalid(error);
  const data: unknown = JSON.parse(source);
  if (!matchesRule(data, bundled)) return invalid('schema');
  const provided = data as Partial<Omit<Config, 'search'>> & { search?: Partial<Config['search']> };
  const base = defaults();
  const config: Config = { ...base, ...provided, search: { ...base.search, ...provided.search } };
  const duplicates = <T>(items: T[], key: (item: T) => string) => new Set(items.map(key)).size !== items.length;
  const repeatedIds = (items: Named[]) => duplicates(items, item => item.id);
  if (repeatedIds(config.categories) || repeatedIds(config.bookshelf) || duplicates(config.search.metadata, m => m.path) ||
    config.bookshelf.some(work => repeatedIds(work.editions) || work.editions.some(edition => repeatedIds(edition.chapters)))) {
    return invalid('duplicate-reference');
  }
  const ids = new Set(config.categories.map(category => category.id));
  if (config.home?.sections.some(id => id !== 'bookshelf' && !ids.has(id))) return invalid('schema');
  return { status: 'valid', config };
}

export type HomeEntry = { kind: 'route'; id: 'search' | 'explore' | 'bookshelf' } | { kind: 'category'; id: string };
export function homeEntries(config: Config): HomeEntry[] {
  const sections = config.home?.sections ?? config.categories.map(category => category.id);
  return [{ kind: 'route', id: 'search' }, ...sections.map((id): HomeEntry => id === 'bookshelf' ?
    { kind: 'route', id } : { kind: 'category', id }), { kind: 'route', id: 'explore' }];
}

export function navigationOrder(config: Config): NavigationRoute[] {
  const explicit = config.navigation?.order ?? [];
  return [...explicit, ...routes.filter(route => !explicit.includes(route))];
}
