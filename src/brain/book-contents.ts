import {normalize} from './catalog';
import {str, type Dict} from './model';
import {pageSlice} from './viewer-model';

export function chooseEdition(editions: Dict[], selected: string, resume?: string) {
  return editions.find(ed => ed.id === selected)
    ?? editions.find(ed => ed.id === resume)
    ?? editions[0];
}

export function chapterPage(chapters: Dict[], query: string, page?: number, focus?: string) {
  const needle = normalize(query);
  const rows = chapters.map((chapter, index) => ({chapter, number:index + 1}));
  const matches = needle ? rows.filter(({chapter,number}) =>
    normalize(str(chapter.title)).includes(needle) || String(number) === needle) : rows;
  const size = 40;
  const first = !needle && focus ? matches.findIndex(row => row.chapter.id === focus) : 0;
  return {...pageSlice(matches, page ?? Math.floor(first / size), size), count:matches.length};
}
