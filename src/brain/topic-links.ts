import {CONTEXT, ENTITY, EVENT, GRAPH, profile} from './graph-profiles';
import {TYPED, type Relation} from './linked-relations';
import {canonical, cmp, current, type Brain, type Obj} from './model';

export const topicLabels = {
  gear: ['Equipment and items', '装備・持ち物'],
  stack: ['Technologies used', '使用技術'],
  places: ['Places', '関連する場所'],
  setups: ['Configurations', '構成記録'],
  lists: ['Related lists', '関連一覧'],
  subjects: ['Related technologies and services', '関連技術・サービス'],
  models: ['Product models', '製品・機種'],
  people: ['People and organizations', '人物・組織'],
  reading: ['Books and titles', '書籍・作品名'],
  other: ['Other subjects', 'その他の対象'],
} as const;
type Group = keyof typeof topicLabels;
type Link = {item: Obj; qualified: boolean};
const technology = ['language', 'technology', 'software', 'service', 'tool'];

// A reference or an indexed evidence marker cannot establish actual use.
function used(b: Brain, edge: Relation) {
  const declared = (edge.type === 'brain:uses' && b.features.includes(TYPED)) ||
    (edge.type === 'brain:implemented-in' && b.features.includes(CONTEXT));
  const p = edge.evidence;
  return declared && !edge.qualified && (!p || (p.provenance.review === 'confirmed' &&
    ['statement', 'observation'].includes(p.provenance.assertion) &&
    !p.condition && !p.valid_from && !p.valid_until && p.confidence !== 'low'));
}

function groupFor(b: Brain, o: Obj, item: Obj, edge: Relation): Group | undefined {
  if (item.type === 'collection' && edge.type === 'references') {
    // Keep back-links to explicitly curated parent lists in the full graph.
    const query = item.data.query as {ids?: unknown} | undefined;
    if (Array.isArray(query?.ids) && query.ids.includes(o.id)) return;
    return 'lists';
  }
  if (o.type === 'collection') return;
  if (b.features.includes(CONTEXT) && item.relations.some(r => r.type === 'brain:configuration-of')) return 'setups';
  const kind = profile(item.raw, ENTITY)?.kind;
  if (typeof kind !== 'string') return;
  if (technology.includes(kind)) return o.type === 'project' && used(b, edge) ? 'stack' : 'subjects';
  if (kind === 'item') return 'gear';
  if (kind === 'place') return 'places';
  if (kind === 'product-model') return 'models';
  if (kind === 'organization' || kind === 'person' || kind === 'character') return 'people';
  if (kind === 'book' || kind === 'media-title') return 'reading';
  return 'other';
}

// Only inspect the current topic's own outgoing links. Do not materialize
// neighborhoods for every card, load linked bodies, or change query membership.
export function topicLinks(b: Brain, o: Obj) {
  const selected = new Map<string, Link & {group: Group}>();
  if (b.invalid || !b.features.includes(GRAPH) || o.status !== 'active' || !current(b, o) ||
      profile(o.raw, ENTITY) || profile(o.raw, EVENT) || b.taxonomy.categories.has(o.id) ||
      !['project', 'concept', 'preference', 'experience', 'decision', 'claim', 'collection'].includes(o.type)) return [];
  for (const edge of o.relations) {
    const item = canonical(b, edge.target);
    if (!item || item.id === o.id || item.status !== 'active' || !current(b, item)) continue;
    const group = groupFor(b, o, item, edge);
    if (!group) continue;
    const prior = selected.get(item.id);
    const qualified = !!(edge.evidence || edge.qualified || prior?.qualified);
    selected.set(item.id, {item, qualified, group: prior?.group === 'stack' ? 'stack' : group});
  }
  const groups = new Map<Group, Link[]>();
  for (const row of selected.values()) {
    const items = groups.get(row.group) ?? [];
    items.push(row);
    groups.set(row.group, items);
  }
  return (Object.keys(topicLabels) as Group[]).flatMap(key => {
    const items = groups.get(key);
    if (!items) return [];
    items.sort((a, b) => cmp(a.item.title, b.item.title) || cmp(a.item.id, b.item.id));
    return [{key, items}];
  });
}

export function categorySections(b: Brain, items: Obj[]) {
  const topics: Obj[] = [], entities: Obj[] = [], records: Obj[] = [];
  for (const item of items) {
    if (b.features.includes(GRAPH) && profile(item.raw, ENTITY)) entities.push(item);
    else if ((b.features.includes(GRAPH) && profile(item.raw, EVENT)) ||
      (b.features.includes(CONTEXT) && item.relations.some(r => r.type === 'brain:configuration-of'))) records.push(item);
    else topics.push(item);
  }
  return {topics, entities, records};
}
