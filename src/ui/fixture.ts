import type { Block, Book, DataProvider, Entry, Preview, SearchHit } from './port';

const repo = 'sample-library';
const block = (id: string, text: string, role: Block['role'] = 'paragraph'): Block => ({ id, role, text });
const arrival = [
  block('arrival-1', '岬への道は、海が見えなくなったところから急に細くなった。足元には貝殻のかけらが混じり、踏むたびに小さな音がした。風が止むと、自分が歩いている音だけが残った。'),
  block('arrival-2', '古い桟橋には船が一艘もなかった。それでも柱には新しい縄が巻かれ、濡れた板の上には小さな足跡が続いていた。誰かが一足先に渡ったのだと思った。'),
  block('door', '青い扉', 'heading'),
  block('arrival-3', '灯台の青い扉には、取っ手の代わりに滑らかな木の輪がついていた。輪に手をかけると、向こうから床を掃く音がして、思わず手を離した。'),
  block('arrival-4', '「開いていますよ」と、扉の向こうで声がした。「ここでは、扉を閉めるのは風が強い日だけですから」'),
  block('arrival-5', '部屋の隅には、濡れた上着を掛けるための釘が並んでいた。その下に、帰りの船の時刻を書いた紙が一枚、石で押さえてあった。'),
  block('arrival-6', '窓辺に腰を下ろすと、見えなかった海が急に近づいた。波の向こうに鈍い光があり、それが向こう岸の灯りなのか、雲の切れ間なのかはわからなかった。'),
];
const tide = [block('tide-1', '翌朝、港の時計はまだ四時を指していた。昨日の足跡は消え、かわりに小さな海藻が板のすき間に挟まっていた。'), block('sound', '遠くの汽笛', 'heading'), block('tide-2', '汽笛が聞こえたとき、最初に動いたのは海鳥だった。羽音が途切れると、波間から白い船のへさきが現れた。'), block('tide-3', '帰りの船に乗る前に、青い扉の木の輪にもう一度触れた。今度は足を止めず、風の中を桟橋まで歩いた。')];
const revised = [block('revised-1', '海沿いの坂をのぼると、灯台の窓に薄い明かりが見えた。暮れかけた空の色を映して、窓ガラスは遠くからでも青く見えた。'), block('window', '窓の明かり', 'heading'), ...arrival.slice(3)];
const index = [block('intro', '端末内で文書を見つけるには、何を索引に入れ、何を原文のまま残すかを先に決めます。ここではファイル名と見出しだけを使います。'), block('api-index', 'API と索引', 'heading'), block('index-2', '入力時には API に問い合わせません。事前に取得した項目の検索キーに対し、空白で分けた語をすべて照合します。'), block('index-3', '例：「ＡＰＩ」を「api」として検索します。表示ラベルや本文は書き換えません。', 'code'), block('index-4', '完全一致、前方一致、部分一致の順に並べると、名前やパスを覚えているときにも見つけやすくなります。')];
const refresh = [block('refresh-1', '新しく作った索引は、準備ができてから入れ替えます。途中の状態を全件取得済みとして扱わないことで、検索結果の意味が変わりません。'), block('refresh-2', '確認の手順', 'heading'), block('refresh-3', 'まず取得済みの範囲を記録し、次に新しい文書の見出しを追加します。最後に、索引の世代と対応するファイル一覧を一緒に切り替えます。')];
const books: readonly Book[] = [
  { id: 'lighthouse', title: '潮の標本', subtitle: '岬の灯台をめぐる短編', shelf: 'fiction', editions: [
    { id: 'original', label: '初版', chapters: [{ id: 'arrival', title: '岬への道', blocks: arrival }, { id: 'tide', title: '朝の汽笛', blocks: tide }] },
    { id: 'revised', label: '改訂版', chapters: [{ id: 'arrivals', title: '灯る窓', blocks: revised }, { id: 'tide', title: '朝の汽笛', blocks: tide }] },
  ] },
  { id: 'local-search', title: '小さな索引のつくり方', subtitle: '端末内検索の設計ノート', shelf: 'technical', editions: [
    { id: 'original', label: '第1版', chapters: [{ id: 'index', title: '名前と見出し', blocks: index }, { id: 'refresh', title: '索引の更新', blocks: refresh }] },
  ] },
];

function entry(id: string, label: string, path: string, kind: Entry['kind'], category: string, bytes?: number): Entry {
  return { id, label, path, kind, category, bytes, repo };
}
const notes = entry('notes', '設計ノート', 'notes/', 'folder', '参考資料');
const stories = entry('stories', '読みもの', 'stories/', 'folder', '創作');
const data = entry('data', '観測資料', 'data/', 'folder', '参考資料');
const empty = entry('empty', '未分類', 'empty/', 'folder', '参考資料');
const partial = entry('partial', '整理中', 'drafts/', 'folder', '参考資料');
const more = entry('large-folder', '資料アーカイブ', 'archive/', 'folder', '参考資料');
const failure = entry('failure', '取得できないフォルダ', 'unavailable/', 'folder', '参考資料');
const revoked = entry('revoked', '閲覧できないフォルダ', 'locked/', 'folder', '参考資料');
const intro = entry('index-notes', '名前と見出し', 'notes/index.md', 'markdown', '参考資料', 612);
const readme = entry('readme', 'この資料室について', 'README.md', 'markdown', '参考資料', 421);
const story = entry('lighthouse-notes', '岬への道', 'stories/arrival.md', 'markdown', '創作', 1492);
const memo = entry('memo', '観測メモ', 'data/memo.txt', 'text', '参考資料', 188);
const samples = entry('samples', '観測一覧', 'data/samples.csv', 'table', '参考資料', 145);
const image = entry('chart-image', '観測の配色見本', 'data/observation.png', 'image', '参考資料', 304);
const unsupported = entry('unsupported', '配布用アーカイブ', 'data/export.zip', 'other', '参考資料', 1256);
const oversized = entry('oversized', '上限を超えた資料', 'data/long.txt', 'text', '参考資料', 2201024);
const invalid = entry('invalid', '形式が壊れた表', 'data/invalid.csv', 'table', '参考資料', 12);
const directories = [notes, stories, data, empty, partial, more, failure, revoked];
const previews: Record<string, Preview> = {
  'index-notes': { kind: 'markdown', blocks: index }, 'lighthouse-notes': { kind: 'markdown', blocks: arrival },
  readme: { kind: 'markdown', blocks: [block('about', 'サンプル資料室', 'heading'), block('about-1', 'この資料室には、操作確認のために用意した文章と観測データだけが入っています。実在のリポジトリや個人の記録ではありません。'), block('browse', '資料の探し方', 'heading'), block('about-2', 'ホームから検索するか、リポジトリのフォルダを開いてください。版と章を選んで読むときは本棚を使えます。')] },
  memo: { kind: 'text', blocks: [block('memo-1', '観測メモ\n午前六時、霧。\n午前九時、海上の視界が回復。\n午後三時、北東の風。')] },
  samples: { kind: 'table', columns: ['時刻', '天候', '風向', '波高（m）', '観測場所'], rows: [['06:00', '霧', '北', '0.4', '桟橋'], ['09:00', '曇り', '北北東', '0.6', '岬'], ['15:00', '晴れ', '北東', '0.7', '桟橋']] },
  'chart-image': { kind: 'image', alt: '浅瀬から沖へ、緑がかった色が濃くなる配色見本', width: 128, height: 64, uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAABACAIAAABdtOgoAAAAd0lEQVR42u3RQQkAIBAAwRXtexnsYRWDIhYi+JBJYJah9Xpe3CuJU4ckpc5hff+EsX2fLDX1AwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHwFZkzrFgQ69TwAAAAASUVORK5CYII=' },
};
const root = [...directories, readme];
const files = [intro, readme, story, memo, samples, image, unsupported, oversized, invalid];
const hits: SearchHit[] = [...root.slice(0, 3), ...files.filter(f => ![samples, oversized, invalid, unsupported].includes(f)),
  { ...intro, heading: 'API と索引', anchor: 'api-index', reading: { book: 'local-search', edition: 'original', chapter: 'index', anchor: 'api-index' } },
  { ...story, heading: '青い扉', anchor: 'door', reading: { book: 'lighthouse', edition: 'original', chapter: 'arrival', anchor: 'door' } },
  { ...readme, heading: '資料の探し方', anchor: 'browse' },
];
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();

export const fixtureProvider: DataProvider = {
  access: 'ready', index: 'ready', books, categories: ['創作', '参考資料'],
  repositories: [{ id: repo, label: 'サンプル資料室', description: '読みものと設計ノートを集めた合成リポジトリ' }, { id: 'sample-empty', label: '空の資料室', description: 'ファイルがない場合の表示サンプル' }],
  search(query, filters) {
    const key = normalize(query);
    if (!key) return [];
    return hits.flatMap(hit => {
      if ((filters.repo && filters.repo !== hit.repo) || (filters.kind && filters.kind !== hit.kind) || (filters.category && filters.category !== hit.category)) return [];
      const fields = [hit.label, hit.path, hit.heading ?? '', hit.category, hit.id === intro.id && !hit.heading ? '入門 設計' : ''].map(normalize);
      if (!key.split(/\s+/).every(term => fields.some(field => field.includes(term)))) return [];
      return [{ hit, rank: fields.includes(key) ? 0 : fields.some(f => f.startsWith(key)) ? 1 : 2 }];
    }).sort((a, b) => a.rank - b.rank || a.hit.path.localeCompare(b.hit.path) || Number(!!a.hit.heading) - Number(!!b.hit.heading)).map(x => x.hit);
  },
  browse(repository, folder) {
    if (repository === 'sample-empty' && !folder) return { status: 'empty' };
    if (repository !== repo) return { status: 'missing' };
    if (!folder) return { status: 'ready', value: { title: 'サンプル資料室', path: '/', entries: root } };
    const dir = directories.find(x => x.id === folder);
    if (!dir) return { status: 'missing' };
    if (dir === empty) return { status: 'empty' };
    if (dir === more) return { status: 'limit' };
    if (dir === failure) return { status: 'failed' };
    if (dir === revoked) return { status: 'locked' };
    return { status: dir === partial ? 'partial' : 'ready', value: { title: dir.label, path: dir.path, entries: dir === notes ? [intro] : dir === stories ? [story] : dir === data ? [memo, samples, image, unsupported, oversized, invalid] : [] } };
  },
  document(id) {
    const found = files.find(f => f.id === id);
    if (!found) return { status: 'missing' };
    if (found === oversized) return { status: 'limit' };
    if (found === invalid) return { status: 'invalid' };
    const preview = previews[id];
    return preview ? { status: 'ready', value: { entry: found, preview } } : { status: 'unsupported' };
  },
  retry() { /* The fixture has no upstream network to retry. */ },
};
