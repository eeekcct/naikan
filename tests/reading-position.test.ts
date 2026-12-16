import {expect,test} from 'bun:test';
import {openBrain,utf8} from '../src/brain/model';
import {demoSource,engineeringSource,fixture,indexedFiles,fixtureSource} from '../src/brain/fixture';
import {chapterArrival,chapterPosition,readingKey,resolvePosition,decodePosition,findParagraph,paragraphChoices} from '../src/brain/reading-position';
import {documentModel} from '../src/core/reader-content';
test('reading state is scoped to source and brain, not snapshot',async()=>{const b=(await openBrain(demoSource()))!,e=(await openBrain(engineeringSource()))!,o=b.objects.get('book')!;expect(readingKey(b,o)).not.toBe(readingKey(e,e.objects.get('book')!));const copy=(await openBrain(fixtureSource(indexedFiles(fixture),'demo','next')))!;expect(readingKey(b,o)).toBe(readingKey(copy,copy.objects.get('book')!));});
test('edition and chapter identity are resolved without substitution',async()=>{const b=(await openBrain(demoSource()))!,o=await (await import('../src/brain/model')).fullObject(b,b.objects.get('book')!);const e=o.data.editions as {id:string;chapters:{id:string}[]}[],p=chapterPosition(b,o,e[0].id,e[0].chapters[0].id)!;expect(p).not.toBeNull();expect(resolvePosition(b,o,p).kind).toBe('ready');expect(resolvePosition(b,o,{...p,edition:'unknown'}).kind).toBe('unavailable');expect(resolvePosition(b,o,{...p,revision:p.revision+1}).kind).toBe('changed');expect(decodePosition(JSON.stringify(p))).toEqual(p);});
test('paragraph identity includes occurrence and heading',()=>{const r=documentModel(utf8('# First\n\nSame text.\n\n# Second\n\nSame text.'),'markdown');if(r.status!=='ready')throw Error('parse failed');const choices=paragraphChoices(r.document);expect(choices.length).toBe(2);const p=choices[1].paragraph,anchor={path:'body.md',...p.anchor,heading:p.headingId};expect(findParagraph(r.document,anchor)).toBe(choices[1].index);expect(findParagraph(r.document,{...anchor,heading:'missing'})).toBeUndefined();});
test('invalid local storage cannot create a fabricated reading position',()=>{for(const value of ['{}','null','{broken','x'.repeat(2049),JSON.stringify({version:1,edition:'../a',chapter:'b',object:'c',revision:1})])expect(()=>decodePosition(value)).toThrow();});

test('storage operations serialize across reader instances and recover from errors',async()=>{const {serializePosition}=await import('../src/brain/reading-persistence');const order:string[]=[];let release!:()=>void;const first=serializePosition('a',()=>new Promise<void>(resolve=>{order.push('write');release=resolve;}));await Promise.resolve();await Promise.resolve();const second=serializePosition('a',async()=>{order.push('read');return 2;});await serializePosition('b',async()=>{order.push('other');});expect(order).toEqual(['write','other']);release();await first;expect(await second).toBe(2);expect(order).toEqual(['write','other','read']);await expect(serializePosition('a',async()=>{throw Error('storage');})).rejects.toThrow('storage');expect(await serializePosition('a',async()=>3)).toBe(3);});

test('ambiguous edition and chapter identifiers cannot restore a position',async()=>{const b=(await openBrain(demoSource()))!,o=await (await import('../src/brain/model')).fullObject(b,b.objects.get('book')!);const editions=o.data.editions as {id:string;chapters:{id:string}[]}[],e=editions[0],c=e.chapters[0];const p=chapterPosition(b,o,e.id,c.id)!;expect(chapterPosition(b,{...o,data:{...o.data,editions:[e,e]}},e.id,c.id)).toBeNull();expect(resolvePosition(b,{...o,data:{...o.data,editions:[{...e,chapters:[c,c]}]}},p).kind).toBe('unavailable');});

test('only the current, fully readable chapter can replace a resume point',()=>{
 const saved={version:1 as const,edition:'first',chapter:'one',object:'book',revision:1};
 const next={...saved,chapter:'two'};
 let resume=saved;
 const arrived=chapterArrival(next);
 function ready(position:typeof saved,path:string){
   if(arrived(position,path,2))resume=position;
 }
 ready(next,'a.md');
 ready(next,'a.md'); // Duplicate delivery while b.md is unavailable.
 ready({...next},'b.md'); // Previous visit to the same chapter.
 expect(resume).toBe(saved);
 ready(next,'b.md'); // Successful retry.
 expect(resume).toBe(next);
 expect(arrived(next,'b.md',2)).toBe(false);
 expect(chapterArrival(saved)(saved,'only.md',1)).toBe(true);
});
