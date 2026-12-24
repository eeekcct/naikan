import {BlueprintPanel} from './blueprint-panel';
import {ModelPanel} from './model-panel';
import {RecipePanel} from './recipe-panel';
import {entityDirectory, matchDirectory} from './entity-directory';
import {EntityFilter} from './entity-filter';
import {TopicShortcuts} from './topic-shortcuts';
import {categorySections} from './topic-links';
import {ReferenceDetails} from './reference-details';
import {ReaderPage,ReaderSurface,ReaderOverlay,readerInsets,useReaderSurface} from './reader-overlay';
import {RunEvents,EventMap} from './run-events-view';
import {TabMemory,useTabState} from './tab-memory';
import {subject,names} from './subject-labels';
import {backlinks,mentions,connections,entityKind,occurrence} from './entity-graph';
import {GraphPanel} from './graph-panel';
import {GRAPH,MENTIONS,profile} from './graph-profiles';
import {decode} from './index-cache';
import {objectPath} from './storage';
import {metricTitle,timeFormat} from './activity-labels';
import { Stack } from 'expo-router';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {BookContents,InlineLink,ArticleLinks,ChapterRoute,ChapterNavigation} from './reader-tools';
import {pageSlice} from './viewer-model';
import {Pager,usePageStart,ScrollContext,type ScrollListener,type ScrollBus} from './viewer-controls';
import {ActivityView} from './activity-view';
import * as Clipboard from 'expo-clipboard';
import {ReadingOptions,Prose,useReadingStyle} from './reading-style';
import {QuietRow} from './design';
import {normalize} from './catalog';
import {Browse} from './browse';
import {SheetHost,Sheet,Skeleton,Input,Pill,useLabel,row,wrap} from './controls';
import {useLibrary} from './session';
import {chooseEdition} from './book-contents';
import {chapterTexts,readChapter,workLabels,verticalTitle} from './chapters';
import {PngImage,MediaPanel,MediaList} from './media-views';
import {GeographicView} from './geographic-view';
import {Timeline,Tree} from './collection-views';
import {privatePosition,savePrivatePosition,clearPrivatePosition} from './private-reading-session';
import {DataGrid} from './data-grid';
import {paragraphImages} from './markdown-media';
import {galleryEntries} from './gallery';
import {Image} from 'expo-image';
import {loadImage,imageMediaType,isPreviewImage,canPreviewImage} from './media';
import {useLanguage,LocalText} from './language';
import { Component,useCallback,useContext,useEffect,useMemo,useState,useRef,type ReactNode,type RefObject,type ComponentRef } from 'react';
import { View,Text,Pressable,ScrollView,useWindowDimensions,type LayoutChangeEvent } from 'react-native';
import {useOpenObject,useOpenShelf} from './tab-history-context';
import { documentModel,tableWindow,chapterBlocks,titleOffset,type Inline,type Block,type Mention } from '../core/reader-content';
import { canonical,content,current,list,str,utf8,views,fullObject,detailObject,cmp,type Brain,type Content,type Obj,type View as ViewSpec } from './model';
import {resultCategory} from './taxonomy';
import { dataTable,datasetView,metric } from './dataset';
import {expandView,projectionItems,projectionView} from './projections';
import {chapterArrival,readingKey,decodePosition,chapterPosition,resolvePosition,paragraphChoices,findParagraph,type Position} from './reading-position';
import {visibleParagraph,type ParagraphLayout} from './reading-scroll';
import {loadReading,saveReading,clearReading} from './reading-persistence';

import {Glyph,SectionTitle,useColors,type GlyphName} from './design';
import {ColumnChart,MetricValue} from './chart';
export {useColors} from './design';
export function Copy({children,muted=false,size=16}:{children:ReactNode;muted?:boolean;size?:number}){const c=useColors();return <Text selectable style={{color:muted?c.muted:c.fg,fontSize:size,lineHeight:size*1.45}}>{children}</Text>;}
export function Heading({children}:{children:ReactNode}){const c=useColors();return <Text accessibilityRole="header" style={{color:c.fg,fontSize:30,fontWeight:'600',letterSpacing:-.8,marginBottom:2}}>{children}</Text>;}
export function ObjectScreen({children,tabbed=false}:{children:ReactNode;tabbed?:boolean}){
 const [reading,setReading]=useState(false);
 return <ChapterRoute.Provider value={setReading}>
  <Stack.Screen options={{headerShown:!reading}}/>
  <StackPage reading={reading} tabbed={tabbed}>{children}</StackPage>
 </ChapterRoute.Provider>;
}
export function StackPage({children,reading=false,tabbed=false}:{children:ReactNode;reading?:boolean;tabbed?:boolean}){
 const c=useColors();
 return <SafeAreaProvider style={{backgroundColor:c.bg}}>
   <SafeAreaView style={{flex:1}} edges={{
    top:reading?'additive':'off',bottom:tabbed?'off':'additive',left:'additive',right:'additive'
   }}>
    <Screen reading={reading}>{children}</Screen>
   </SafeAreaView>
  </SafeAreaProvider>;
}
export function Screen({children,reading=false}:{children:ReactNode;reading?:boolean}){
 const style=useReadingStyle();
 const memory=useContext(TabMemory);
 const restoreY=useRef<number>(Number(memory?.get('offset')??0));
 const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
 const reader=useReaderSurface(y=>scroll.current?.scrollTo({y,animated:false}));
 const chapter=reading||!!reader.menu;
 const c=useColors(),viewport=useRef<ComponentRef<typeof View>>(null),listeners=useRef(new Set<ScrollListener>()),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),last=useRef(0),generation=useRef(0);
 const bus=useMemo<ScrollBus>(()=>({jump(node,offset){
   if(!node){scroll.current?.scrollTo({y:0,animated:false});return;}
   viewport.current?.measureInWindow((_x,top)=>node.measureInWindow((_left,y)=>{
    scroll.current?.scrollTo({y:Math.max(0,last.current+y-top+offset-12),animated:false});
   }));
  },subscribe(fn){listeners.current.add(fn);return()=>{listeners.current.delete(fn);};}}),[]);
 useEffect(()=>()=>{generation.current++;if(timer.current!==undefined)clearTimeout(timer.current);},[]);
 return <SheetHost><View ref={viewport} collapsable={false} style={{flex:1,minHeight:0}}><ScrollContext.Provider value={bus}><ReaderSurface.Provider value={reader.surface}>
 <ScrollView ref={scroll} onLayout={e=>reader.layout(e.nativeEvent.layout.height)} onContentSizeChange={(_,height)=>{
  reader.content(height);
  const y=restoreY.current;
  if(y>0&&height>=y){restoreY.current=0;scroll.current?.scrollTo({y,animated:false});}
 }} onScrollBeginDrag={()=>{restoreY.current=0;reader.drag();}}
 style={{flex:1,minHeight:0,marginBottom:chapter?readerInsets.progress:0,backgroundColor:chapter?style.bg:c.bg}}
 contentContainerStyle={{flexGrow:chapter?1:undefined,paddingHorizontal:20,paddingTop:chapter?readerInsets.top:18,gap:18,maxWidth:900,width:'100%',alignSelf:'center',paddingBottom:chapter?readerInsets.bottom-readerInsets.progress:32}}
 keyboardShouldPersistTaps="handled" scrollEventThrottle={chapter?32:100} onScroll={event=>{
  const y=event.nativeEvent.contentOffset.y;if(!Number.isFinite(y)||Math.abs(y-last.current)<1)return;
  reader.scroll(y);
  last.current=y;memory?.set('offset',y);
  if(timer.current!==undefined)clearTimeout(timer.current);const g=++generation.current;if(!listeners.current.size)return;
  const pending=[...listeners.current];timer.current=setTimeout(()=>{viewport.current?.measureInWindow((_x,top,_w,height)=>{if(g!==generation.current)return;for(const fn of pending)if(listeners.current.has(fn))fn(top,height);});},650);
 }}>{children}</ScrollView>
 <ReaderOverlay reader={reader} bg={style.bg} fg={style.fg}/>
 </ReaderSurface.Provider></ScrollContext.Provider></View></SheetHost>;
}
export function Card({children}:{children:ReactNode}){const c=useColors();return <View style={{borderTopColor:c.line,borderTopWidth:1,paddingVertical:16,gap:12}}>{children}</View>;}
export function Action({label,onPress}:{label:string;onPress:()=>void}){const c=useColors();return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed})=>({minHeight:44,justifyContent:'center',paddingVertical:10,paddingHorizontal:14,backgroundColor:pressed?c.line:c.fill,borderRadius:9})}><Text style={{color:c.accent,fontSize:15,fontWeight:'500'}}>{label}</Text></Pressable>;}
function typeIcon(type:string):GlyphName{return type==='work'?'book':type==='collection'||type==='project'?'folder':type==='dataset'?'chart':type==='page'?'grid':'document';}
export function ObjectLink({o,compact=false,record,layout,directory=false,alias,category}:{
 o:Obj; compact?:boolean; record?:()=>void; layout?:(e:LayoutChangeEvent)=>void; directory?:boolean; alias?:string; category?:string;
}){
 const {t,language}=useLanguage(),kind=subject(o),kindLabel=names(kind)?.[language==='ja'?1:0]??t(kind);
 const l=useLabel(),c=useColors(),open=useOpenObject();
 const date=record?(occurrence(o).on||String(o.raw.updated_at??'').slice(0,10)):'';
 const alternate=alias?l('Alias · ','別名 · ')+alias:undefined;
 const meta=record?[category&&(kind==='concept'||category===kindLabel)?undefined:kindLabel,category,date].filter(Boolean).join(' · '):'';
 const detail=directory?[kindLabel,alternate??o.summary].filter(Boolean).join(' · '):!compact?o.summary:undefined;
 const label=record?[o.title,meta,detail].filter(Boolean).join(' · '):directory?[o.title,kindLabel,alternate].filter(Boolean).join(' · '):o.title;
 return <Pressable accessibilityRole="button" onLayout={layout} accessibilityLabel={label}
   onPress={()=>{record?.();open(o.id);}} style={({pressed})=>({flexDirection:'row',alignItems:'center',
   gap:12,borderBottomWidth:1,borderColor:c.line,paddingVertical:compact?9:12,minHeight:compact?44:54,backgroundColor:pressed?c.fill:c.bg})}>
   <View style={{width:29,alignItems:'center'}}><Glyph name={typeIcon(o.type)} color={c.muted} size={23}/></View>
   <View style={{flex:1,gap:4}}>
     <Text style={{color:c.fg,fontSize:16,fontWeight:'500'}} numberOfLines={2}>{o.title}</Text>
     {record?<Text numberOfLines={1} style={{color:c.muted,fontSize:12,lineHeight:18}}>{meta}</Text>:null}
     {detail?<Text numberOfLines={1} style={{color:c.muted,fontSize:13,lineHeight:18}}>{detail}</Text>:null}
     {o.status!=='active'?<Copy muted size={12}>{o.status}</Copy>:null}
   </View>
   <Glyph name="chevron" color={c.muted} size={15}/>
 </Pressable>;
}
// Store the first visible ID in addition to the raw scroll offset. Layout can
// change between visits (rotation, text size or a different number of columns).
function useListAnchor(key:string|undefined,rows:Obj[],grid=false){
 const memory=useContext(TabMemory),bus=useContext(ScrollContext);
 const root=useRef<ComponentRef<typeof View>>(null),boxes=useRef(new Map<string,{y:number;h:number}>());
 const first=useRef<string|undefined>(undefined),oldGrid=useRef(grid);
 useEffect(()=>{
   const current=new Set(rows.map(row=>row.id));
   for(const id of boxes.current.keys())if(!current.has(id))boxes.current.delete(id);
 },[rows]);
 const [pending]=useState(()=>key?memory?.get(key) as string|undefined:undefined);
 const restore=useRef(pending);
 useEffect(()=>bus?.subscribe(top=>{
   root.current?.measureInWindow((_x,y)=>{
     first.current=y>=top?undefined:rows.find(o=>{
       const pos=boxes.current.get(o.id);
       return pos&&pos.y+pos.h+y>top;
     })?.id;
     if(key)memory?.set(key,first.current);
   });
 }),[bus,rows,memory,key]);
 useEffect(()=>{
   if(oldGrid.current!==grid){oldGrid.current=grid;restore.current=first.current;}
   if(!restore.current)return;
   const frame=requestAnimationFrame(()=>{
     const id=restore.current,pos=id&&rows.some(o=>o.id===id)&&boxes.current.get(id);
     if(pos&&root.current)bus?.jump(root.current,pos.y);
     restore.current=undefined;
   });
   return()=>cancelAnimationFrame(frame);
 },[grid,bus,rows]);
 return {root,layout:(id:string)=>(e:LayoutChangeEvent)=>{
   const {y,height}=e.nativeEvent.layout;
   boxes.current.set(id,{y,h:height});
 }};
}
export function Objects({items,compact=false,record,collectionId,graph=false,searchBrain}:{graph?:boolean;collectionId?:string;record?:()=>void;items:Obj[];compact?:boolean;searchBrain?:Brain}){
 const {t}=useLanguage(),{ref,top}=usePageStart();
 const l=useLabel();
 const [query,search]=useTabState('list-query:'+collectionId,'');
 const [restored,rememberPage]=useTabState('list-page:'+(collectionId??'results'),0);
 const [selected,choose]=useTabState('list-kind:'+collectionId,'');
 const directory=useMemo(()=>graph&&collectionId?entityDirectory(items):undefined,[graph,collectionId,items]);
 const canSearch=!!collectionId&&(!!directory||items.length>50);
 const needle=canSearch?normalize(query):'';
 const filtered=useMemo(()=>directory&&matchDirectory(directory,needle,selected),[directory,needle,selected]);
 const results=useMemo(()=>filtered?.matches??(needle?items.filter(item=>[item.title,...item.aliases].some(x=>normalize(x).includes(needle))):items),[items,needle,filtered]);
 const [position,set]=useState({items,page:record||collectionId?restored:0});
 const {visible,page,pages}=pageSlice(results,collectionId||position.items===items?position.page:0,50);
 const {root,layout}=useListAnchor(record||collectionId?'anchor:'+(collectionId??'results'):undefined,visible);
 const change=(next:number)=>{if(record||collectionId)rememberPage(next);set({items,page:next});top();};
 return items.length?<View ref={ref} collapsable={false}>
   {canSearch?<><Input label={directory?l('Find by name or alias','名前・別名で検索'):l('Search this list','この一覧を検索')} value={query} change={v=>{search(v);change(0);}}/>
     {directory&&filtered?<EntityFilter result={filtered} size={items.length} multiple={directory.kinds.size>1}
       choose={kind=>{choose(kind);change(0);}} reset={filtered.kind||query?()=>{choose('');search('');change(0);}:undefined}/>
       :<Copy muted size={13}>{results.length} / {items.length}</Copy>}</>:null}
   {!results.length?<Copy muted>{t('No matching objects.')}</Copy>:null}
   <Pager page={page} pages={pages} change={change}/>
   <View ref={root} collapsable={false}>{visible.map(o=><ObjectLink key={o.id} o={o} compact={compact} record={record} category={searchBrain&&resultCategory(searchBrain,o)} directory={!!directory} alias={filtered?.aliases.get(o.id)} layout={layout(o.id)}/>)}</View>
   <Pager page={page} pages={pages} change={change}/>
 </View>:<Copy muted>{t("No matching objects.")}</Copy>;
}
export class ViewBoundary extends Component<{children:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return {failed:true};}render(){return this.state.failed?<Copy muted><LocalText message="Invalid or unsupported content. Return to the list."/></Copy>:this.props.children;}}
function useLoad<T>(id:string,load:()=>Promise<T>){
 const [attempt,setAttempt]=useState(0),key=JSON.stringify([id,attempt]);
 const [result,setResult]=useState<{key:string;value?:T;error?:string}>({key:''});useEffect(()=>{let live=true;load().then(value=>{if(live)setResult({key,value});},e=>{if(live)setResult({key,error:e instanceof Error?e.message:'Unavailable'});});return()=>{live=false;};/* key identifies immutable snapshot and request */ // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);return {...(result.key===key?result:{key}),retry:()=>setAttempt(n=>n+1)};}
function LoadError({message,retry}:{message:string;retry:()=>void}){
 const {t}=useLanguage(),l=useLabel();
 return <View style={{gap:8}}><Copy muted>{t(message)}</Copy><Action label={l('Retry','再試行')} onPress={retry}/></View>;
}
function MentionLink({target,text}:{target:string;text:string}){
 const open=useOpenObject();
 return <Text accessibilityRole="link" style={{textDecorationLine:'underline',fontWeight:'600'}} onPress={()=>open(target)}>{text}</Text>;
}
function Inlines({items}:{items:Inline[]}){const {t}=useLanguage();return <>{items.map((a,i)=>a.kind==='text'&&a.target?<MentionLink key={i} target={a.target} text={a.text}/>:a.kind==='text'||a.kind==='code'?<Text key={i}>{a.text}</Text>:a.kind==='break'?<Text key={i}>{'\n'}</Text>:a.kind==='link'?<InlineLink key={i} href={a.href}><Inlines items={a.children}/></InlineLink>:a.kind==='image'?<Text key={i}>{a.alt?'['+t('Image: ')+a.alt+']':'['+t('Image')+']'}</Text>:<Text key={i} style={a.kind==='strong'?{fontWeight:'bold'}:a.kind==='emphasis'?{fontStyle:'italic'}:undefined}><Inlines items={'children' in a?a.children:[]}/></Text>)}</>;}
type MediaContext={b:Brain;o:Obj;c:Content};
type InlineMedia=MediaContext&{selected:string|null;select:(key:string)=>void};
function ParagraphImages({media,block}:{media:InlineMedia;block:Extract<Block,{kind:'paragraph'}>}){
 const {t}=useLanguage();
 if(!canPreviewImage(media.b))return null;
 return <>{paragraphImages(media.o,media.c,block.inlines).map(({file,alt})=>{
  const key=JSON.stringify([block.paragraphIndex,file.path]),active=media.selected===key;
  return <View key={key} style={{gap:6}}><Action label={(active?t("Hide image: "):t("Preview image: "))+(alt||file.path)} onPress={()=>media.select(key)}/>{active?<PngImage key={key} b={media.b} o={media.o} c={file}/>:null}</View>;
 })}</>;
}
type ScrollTracking={root:RefObject<ComponentRef<typeof View>|null>;layout:(index:number,event:LayoutChangeEvent)=>void};
function CodeBlock({text,scale}:{text:string;scale:number}){
 const [status,set]=useState(''),l=useLabel(),c=useColors();
 return <View style={{backgroundColor:c.fill,padding:14,borderRadius:9,gap:8}}>
 <View style={{alignSelf:'flex-end'}}><Pill title={status||l('Copy code','コードをコピー')} press={()=>{
 void Clipboard.setStringAsync(text).then(ok=>set(ok?l('Copied','コピーしました'):l('Copy failed','コピーできません')),()=>set(l('Copy failed','コピーできません')));
 }}/></View>
 <ScrollView horizontal><Text selectable style={{fontFamily:'monospace',fontSize:14*scale,lineHeight:22*scale,color:c.fg}}>{text}</Text></ScrollView></View>;
}
function Article({blocks,scale,source}:{blocks:Block[];scale:number;source?:MediaContext}){
 const {t}=useLanguage(),c=useColors(),[show,set]=useState(false),[active,select]=useState(0);
 const bus=useContext(ScrollContext),root=useRef<ComponentRef<typeof View>>(null),positions=useRef(new Map<number,number>());
 const [selected,choose]=useState<string|null>(null);
 const media=source?{...source,selected,select:(key:string)=>choose(v=>v===key?null:key)}:undefined;
 const headings=useMemo(()=>blocks.flatMap((b,i)=>b.kind==='heading'?[{...b.heading,i}]:[]),[blocks]);
 useEffect(()=>bus?.subscribe(top=>{
 root.current?.measureInWindow((_x,y)=>{
 let index=0;for(const h of headings)if((positions.current.get(h.i)??Infinity)+y<=top+30)index=h.i;
 select(index);
 });
 }),[bus,headings]);
 return <>
 {headings.length?<View style={{alignSelf:'flex-start'}}><Pill title={t('Contents')} press={()=>set(true)}/></View>:null}
 {show?<Sheet title={t('Contents')} close={()=>set(false)}>
 {headings.map(h=><Pressable accessibilityRole="button" accessibilityLabel={h.text} key={h.i} accessibilityState={{selected:h.i===active}} onPress={()=>{set(false);select(h.i);bus?.jump(root.current,positions.current.get(h.i)??0);}} style={{minHeight:46,borderRadius:7,backgroundColor:h.i===active?c.fill:c.bg,padding:12,paddingLeft:12+8*(h.level-1)}}>
 <Text style={{color:c.fg,fontWeight:h.i===active?'600':'400'}}>{h.text}</Text></Pressable>)}</Sheet>:null}
 {source?<ArticleLinks b={source.b} o={source.o} path={source.c.path}><Blocks blocks={blocks} scale={scale} media={media} outline={{root,mark:(i,y)=>positions.current.set(i,y)}}/></ArticleLinks>:<Blocks blocks={blocks} scale={scale} outline={{root,mark:(i,y)=>positions.current.set(i,y)}}/>}
 {headings.length>1?<Pill title={t('Contents')} press={()=>set(true)}/>:null}
 </>;
}
function Related({b,o}:{b:Brain;o:Obj}){
 const {t}=useLanguage(),l=useLabel(),open=useOpenObject(),c=useColors();
 const [show,set]=useState(false),[preview,select]=useState<Obj>(),[q,change]=useState(''),[limit,more]=useState(30);
 const [mode,filter]=useState(0);
 const links=useMemo(()=>{
 const out=o.relations.filter(r=>!(b.taxonomy.categories.has(o.id)&&r.type==='part_of')).map(r=>({item:canonical(b,r.target),kind:r.type,direction:1}));
 const incoming=backlinks(b,o.id);
 const graph=b.features.includes(GRAPH)&&current(b,o)?connections(b,o):undefined;
 const shown=new Set(graph?[...graph.links,...graph.history].map(x=>x.item.id):[]);
 return [...out,...incoming.map(item=>({item,kind:'',direction:2}))].filter(x=>!x.item||!shown.has(x.item.id));
 },[b,o]);
 if(!links.length)return null;
 const group=(x:typeof links[number])=>!x.item?4:x.direction===2?2:x.kind==='related_to'?3:1;
 const names=[l('All','すべて'),l('References','参照先'),l('Referenced by','参照元'),l('Related articles','関連記事'),t('Unavailable reference')];
 const destinations=new Map<string,Set<number>>();
 for(const x of links){
   if(!x.item)continue;
   const groups=destinations.get(x.item.id)??new Set<number>();
   groups.add(group(x));destinations.set(x.item.id,groups);
 }
 const displayed=new Set<string>();
 const results=links.filter(x=>(!mode||group(x)===mode)&&(!q||x.item?.title.toLowerCase().includes(q.toLowerCase()))).filter(x=>{
   if(!x.item)return true;
   if(displayed.has(x.item.id))return false;
   displayed.add(x.item.id);return true;
 }).sort((a,b)=>group(a)-group(b));
 const broken=links.filter(x=>!x.item).length;
 return <View style={{gap:8}}>
 {broken<links.length?<Pill title={t('Related knowledge')+' · '+destinations.size} press={()=>{select(undefined);set(true);}}/>:null}
 {broken?<View style={row}><Glyph name="broken" size={18} color={c.muted}/><Copy muted size={13}>{t('Unavailable reference')} · {broken}</Copy></View>:null}
 {show?<Sheet title={t('Related knowledge')} close={()=>preview?select(undefined):set(false)}>
 {preview?<><SectionTitle>{preview.title}</SectionTitle>
 {preview.summary?<Copy>{preview.summary}</Copy>:null}
 {preview.tags.length?<Copy muted size={13}>{preview.tags.join(' · ')}</Copy>:null}
 <Pill wide active title={l('Open article','記事を開く')} press={()=>{set(false);open(preview.id);}}/>
 <Pill title={l('Back to list','一覧に戻る')} press={()=>select(undefined)}/></>:<>
 {links.length>6?<Input label={l('Search related items','関連知識を検索')} value={q} change={change}/>:null}
 {links.length>6?<View style={wrap}>{names.map((title,i)=>!i||links.some(x=>group(x)===i)?<Pill key={i} title={title} active={mode===i} press={()=>{filter(i);more(30)}}/>:null)}</View>:null}
 <Copy muted size={12}>{results.length+t(' results')}</Copy>
 {results.slice(0,limit).map((x,i)=><View key={i}>
 {(!i||group(x)!==group(results[i-1]))&&links.length>1?<SectionTitle>{names[group(x)]}</SectionTitle>:null}
 {x.item?<QuietRow icon={typeIcon(x.item.type)} label={x.item.title} detail={[...[...destinations.get(x.item.id)??[]].map(k=>names[k]),x.item.summary].filter(Boolean).join(' · ')} onPress={()=>select(x.item)}/>
 :<View style={row}><Glyph name="broken" size={17} color={c.muted}/><Copy muted>{x.kind} · {t('Unavailable reference')}</Copy></View>}
 </View>)}
 {results.length>limit?<Pill title={t('Show more · ')+limit} press={()=>more(limit+30)}/>:null}
 </>}</Sheet>:null}
 </View>;
}

function MarkdownBlocks({blocks,scale,source,onVisible,title}:{blocks:Block[];title?:string;scale:number;source?:MediaContext;onVisible?:(index:number)=>void}){
 const [selected,setSelected]=useState<string|null>(null),root=useRef<ComponentRef<typeof View>>(null),layouts=useRef(new Map<number,ParagraphLayout>()),bus=useContext(ScrollContext);
 const [paragraph,locate]=useState<number>(),{p}=useReadingStyle();
 const wasVertical=useRef(p.vertical);
 useEffect(()=>{
  if(p.vertical===wasVertical.current)return;
  wasVertical.current=p.vertical;
  if(p.vertical)bus?.jump(null,0);
  else if(paragraph!==undefined){
   const frame=requestAnimationFrame(()=>{const y=layouts.current.get(paragraph)?.y;if(y!==undefined)bus?.jump(root.current,y);});
   return ()=>cancelAnimationFrame(frame);
  }
 },[bus,paragraph,p.vertical]);
 useEffect(()=>{if(!bus)return;let live=true;const remove=bus.subscribe((top,height)=>{root.current?.measureInWindow((_x,y,_w,_h)=>{if(!live)return;const index=visibleParagraph(layouts.current.values(),top-y,height);if(index!==undefined){locate(index);onVisible?.(index);}});});return()=>{live=false;remove();};},[bus,onVisible]);
 const tracking:ScrollTracking={root,layout:(index,event)=>{const {y,height}=event.nativeEvent.layout;layouts.current.set(index,{index,y,height});}};
 const media=source?{...source,selected,select:(key:string)=>setSelected(v=>v===key?null:key)}:undefined;
 return <Prose blocks={blocks} paragraph={paragraph} onVisible={index=>{locate(index);onVisible?.(index);}} title={title}><Blocks blocks={blocks} scale={scale} media={media} tracking={tracking} prose/></Prose>;
}
function MarkdownTable({block,scale}:{block:Extract<Block,{kind:'table'}>;scale:number}){
 const c=useColors(),l=useLabel(),width=Math.max(112,Math.min(220,144*scale));
 const [query,search]=useState(''),[index,go]=useState(0);
 const page=useMemo(()=>tableWindow(block.rows,query,index),[block.rows,query,index]);
 return <View style={{gap:8}}>
   {block.rows.length>31?<><Input label={l('Search table','表の中を検索')} value={query} change={q=>{search(q);go(0);}}/>
     <View style={wrap}>
       {page.index>0?<Pill title={l('Previous','前へ')} press={()=>go(page.index-1)}/>:null}
       <Copy muted size={13}>{page.total}{l(' rows',' 件')}{page.pages>1?' · '+(page.index+1)+' / '+page.pages:''}</Copy>
       {page.index+1<page.pages?<Pill title={l('Next','次へ')} press={()=>go(page.index+1)}/>:null}
     </View></>:null}
   <ScrollView horizontal style={{maxWidth:'100%',alignSelf:'stretch'}}><View style={{borderWidth:1,borderColor:c.line,borderRadius:6,overflow:'hidden'}}>{page.rows.map((row,i)=><View key={i} style={{flexDirection:'row',borderTopWidth:i?1:0,borderColor:c.line,backgroundColor:i===0?c.fill:c.bg}}>{row.map((cell,j)=><View key={j} style={{width,padding:10,borderLeftWidth:j?1:0,borderColor:c.line}}><Text selectable style={{color:c.fg,fontSize:14*scale,lineHeight:21*scale,fontWeight:i===0?'600':'400',textAlign:block.align[j]??'left'}}><Inlines items={cell}/></Text></View>)}</View>)}</View></ScrollView>
 </View>;
}
function Blocks({blocks,scale=1,media,tracking,outline,prose}:{blocks:Block[];scale?:number;media?:InlineMedia;tracking?:ScrollTracking;prose?:boolean;outline?:{root:ScrollTracking['root'];mark:(i:number,y:number)=>void}}){const c=useColors(),style=useReadingStyle();return <View ref={tracking?.root??outline?.root} collapsable={!tracking&&!outline} style={{gap:15}}>{blocks.map((b,i)=>{if(b.kind==='heading')return <Text key={i} onLayout={outline?e=>outline.mark(i,e.nativeEvent.layout.y):undefined} accessibilityRole="header" style={{color:prose?style.fg:c.fg,fontSize:(b.heading.level===1?26:20)*scale,fontWeight:'600',lineHeight:(b.heading.level===1?33:27)*scale}}><Inlines items={b.inlines}/></Text>;if(b.kind==='paragraph')return <View key={i} onLayout={tracking?event=>tracking.layout(b.paragraphIndex,event):undefined} style={{gap:8}}><Text selectable style={prose?style.font:{color:c.fg,fontSize:17*scale,lineHeight:29*scale}}><Inlines items={b.inlines}/></Text>{media?<ParagraphImages media={media} block={b}/>:null}</View>;if(b.kind==='table')return <MarkdownTable key={i} block={b} scale={scale}/>;if(b.kind==='code')return <CodeBlock key={i} text={b.text} scale={scale}/>;if(b.kind==='quote')return <View key={i} style={{borderLeftWidth:3,borderColor:c.line,paddingLeft:12}}><Blocks blocks={b.blocks} scale={scale} media={media} prose={prose}/></View>;if(b.kind==='list')return <View key={i} style={{gap:6}}>{b.items.map((item,j)=><View key={j} style={{flexDirection:'row',gap:8}}><Text style={prose?style.font:{color:c.fg,fontSize:17*scale,lineHeight:29*scale}}>{b.ordered?String(b.start+j)+'.':'•'}</Text><View style={{flex:1}}><Blocks blocks={item} scale={scale} media={media} prose={prose}/></View></View>)}</View>;return <View key={i} style={{height:1,backgroundColor:c.line}}/>;})}</View>;}
export function Document({text,markdown=true,scale=1,title,source,anchors}:{text:string;anchors?:Mention[];markdown?:boolean;scale?:number;title?:string;source?:MediaContext}){const {t}=useLanguage();const m=useMemo(()=>documentModel(utf8(text),markdown?'markdown':'text',anchors),[text,markdown,anchors]);if(m.status!=='ready')return <Copy muted>{t("Document unavailable: ")}{m.status}</Copy>;const blocks=titleOffset(m.document.blocks[0],title)?m.document.blocks.slice(1):m.document.blocks;return <Article blocks={blocks} scale={scale} source={source}/>;}
async function articleBody(b:Brain,o:Obj,c:Content){
 if(b.features.includes(GRAPH)&&profile(o.raw,MENTIONS)&&b.source.readBytes){
  if(b.invalid||!o.content.includes(c))throw Error('Unavailable content');
  const bytes=await b.source.readBytes(objectPath(b,o.id,c.path));
  if(b.invalid)throw Error('Snapshot index invalid');
  const text=decode(bytes);
  return {text,anchors:mentions(b,o,c.path,bytes,text)};
 }
 return {text:await content(b,o,c),anchors:undefined};
}
function Body({b,o,c,scale=1,title}:{b:Brain;o:Obj;c:Content;scale?:number;title?:string}){
 const r=useLoad(b.source.key+':'+o.id+':'+o.revision+':'+c.path,()=>articleBody(b,o,c));
 if(r.error)return <LoadError message={r.error} retry={r.retry}/>;
 if(!r.value)return <Skeleton/>;
 return <Document text={r.value.text} anchors={r.value.anchors} markdown={c.media_type==='text/markdown'} scale={scale} title={title} source={{b,o,c}}/>;
}
function BodyList({b,o,scale=1,title}:{b:Brain;o:Obj;scale?:number;title?:string}){const {t}=useLanguage();return <>{o.content.map((c,i)=>c.role==='primary'&&['text/markdown','text/plain'].includes(c.media_type)?<Body key={c.path} b={b} o={o} c={c} scale={scale} title={i===0?title:undefined}/>:<Copy key={c.path} muted size={13}>{c.path} · {c.media_type}{isPreviewImage(c)&&canPreviewImage(b)?null:t(" — preview unsupported (metadata only)")}</Copy>)}</>;}
function TablePages({b,o,v}:{b:Brain;o:Obj;v?:ViewSpec}){
 const {t}=useLanguage(),l=useLabel(),[offset,setOffset]=useState(0),[attempt,retry]=useState(0),[hidden,hide]=useState(new Set<number>());
 const window={offset,limit:100};
 const r=useLoad([b.source.key,o.id,v?.id,v?.dataset,offset,attempt].join(':'),()=>v?datasetView(b,o,v,window):dataTable(b,o,window));
 if(r.error)return <><Copy muted>{t(r.error)}</Copy><View style={wrap}>
 {offset>0?<Pill title={t('Previous rows')} press={()=>setOffset(offset-100)}/>:null}
 <Pill title={l('Retry','再試行')} press={()=>retry(attempt+1)}/></View></>;
 return r.value?<DataGrid {...r.value} move={setOffset} visibility={{hidden,hide}}/>:<Skeleton/>;
}
function DataView({b,o,v,index}:{b:Brain;o:Obj;v:ViewSpec;index:number}){const {t,language}=useLanguage();const r=useLoad(b.source.key+':'+o.id+':'+index+':'+String(v.projection??v.id??v.kind),()=>datasetView(b,o,v));if(r.error)return <LoadError message={r.error} retry={r.retry}/>;if(!r.value)return <Skeleton/>;if(r.value.nextOffset!==null)return <Copy muted>{t('This view requires complete collection data.')}</Copy>;const {columns,rows}=r.value;if(v.kind==='map'||v.kind==='route')return <GeographicView rows={rows} columns={columns} spec={v}/>;if(v.kind==='comparison')return <DataGrid columns={columns} rows={rows}/>;if(v.kind==='metric'){const m=metric(rows,columns,str(v.field),str(v.operation));return <MetricValue value={m.value} unit={m.unit==='1'?undefined:m.unit} formatValue={timeFormat(str(v.field),m.unit)} label={metricTitle(str(v.field),str(v.operation),language)} note={m.count+' / '+m.rows+t(' non-null rows')}/>;}if(v.kind==='rollup-chart'){
  const geo=o.data.views?views(o).find(x=>x.dataset===v.dataset&&(x.kind==='map'||x.kind==='route')):undefined;
  return <ActivityView rows={rows} columns={columns} v={v} geo={geo}/>;
 }const x=columns.findIndex(c=>c.name===v.x),y=columns.findIndex(c=>c.name===v.y);if(x<0||y<0||!['integer','number'].includes(columns[y].type))return <Copy muted>{t("Unsupported chart columns")}</Copy>;const items=rows.map(row=>({label:row[x]||'—',value:row[y]!==''&&Number.isFinite(Number(row[y]))?Number(row[y]):null}));return <ColumnChart items={items} unit={columns[y].unit} title={columns[y].name+t(' by ')+columns[x].name}/>;}
function Dataset({b,o}:{b:Brain;o:Obj}){return <TablePages b={b} o={o}/>;}
const coverColors=[['#334b49','#d9e1ca'],['#715446','#f1dfc5'],['#40546d','#e0e9ef'],['#625c70','#ede5ee'],['#776d49','#faf1d8'],['#39433e','#dbe5da']];
function TextCover({o,width}:{o:Obj;width:number}){const {t}=useLanguage();const color=coverColors[Array.from(o.id).reduce((n,ch)=>n+ch.charCodeAt(0),0)%coverColors.length],shelf=typeof o.data.shelf==='string'?o.data.shelf:t('Work');
 if(width<=64)return <View accessible={false} style={{width,aspectRatio:2/3,backgroundColor:color[0],borderRadius:4,padding:6,justifyContent:'center'}}>
   <Text numberOfLines={2} maxFontSizeMultiplier={1.4} style={{fontFamily:'serif',fontSize:12,fontWeight:'500',color:color[1]}}>{o.title}</Text>
 </View>;
 return <View style={{width,aspectRatio:2/3,backgroundColor:color[0],borderRadius:4,overflow:'hidden',padding:Math.max(8,width*.095),justifyContent:'space-between'}}><View style={{position:'absolute',left:0,top:0,bottom:0,width:4,backgroundColor:'#00000022'}}/><Text numberOfLines={1} style={{color:color[1],fontSize:Math.max(8,width*.08),letterSpacing:1.2,textTransform:'uppercase'}}>{shelf}</Text><View style={{gap:8}}><View style={{height:1,width:'36%',backgroundColor:color[1]}}/><Text numberOfLines={4} style={{fontFamily:'serif',fontSize:Math.max(13,width*.15),lineHeight:Math.max(17,width*.19),fontWeight:'500',color:color[1]}}>{o.title}</Text></View><View style={{alignSelf:'flex-end',borderWidth:1,borderColor:color[1],borderRadius:30,width:width*.25,height:width*.25,opacity:.65,justifyContent:'center',alignItems:'center'}}><View style={{height:1,width:'100%',backgroundColor:color[1],transform:[{rotate:'-35deg'}]}}/></View></View>;}
function Cover({b,o,width,enabled=true}:{b:Brain;o:Obj;width:number;enabled?:boolean}){
 const declared=enabled&&!b.invalid&&!b.source.sessionOnly&&b.source.readBytes&&current(b,o)?o.content.find(c=>c.role==='cover'&&imageMediaType(c.media_type)):undefined;
 return declared?<ImageCover key={b.source.key+':'+o.id+':'+o.revision+':'+declared.path} b={b} o={o} c={declared} width={width}/>:<TextCover o={o} width={width}/>;
}
function ImageCover({b,o,c,width}:{b:Brain;o:Obj;c:Content;width:number}){
 const [failed,setFailed]=useState(false);
 const r=useLoad(b.source.key+':cover:'+o.id+':'+o.revision+':'+c.path,()=>loadImage(b,o,c));
 if(b.invalid||failed||!r.value)return <TextCover o={o} width={width}/>;
 return <View style={{width,aspectRatio:2/3,borderRadius:4,overflow:'hidden'}}><Image source={{uri:r.value.uri}} cachePolicy="none" autoplay={false} contentFit="contain" style={{width:'100%',height:'100%'}} onError={()=>setFailed(true)}/></View>;
}
function WorkLabels({o,compact=false}:{o:Obj;compact?:boolean}){
 const {t}=useLanguage(), colors=useColors(), {sources,leads,other}=workLabels(o.tags);
 const groups:[string,string[]][]=[[t('Source work'),sources],[t('Lead characters'),leads],[t('Tags'),compact?[]:other]];
 return <>{groups.map(([label,values])=>
   values.length?<Text key={label} numberOfLines={compact?2:undefined} style={{fontSize:compact?12:14,lineHeight:compact?17:21,color:colors.muted}}>
    {label} · {values.join(' / ')}
   </Text>:null)}</>;
}
function useReload(){
 const s=useLibrary(),repo=s.library?.repository;
 return repo?()=>s.openRepository(repo.identity):s.library?.brain?.id==='engineering-showcase'?s.engineering:s.demo;
}
function Shelf({b,items,groups,o,v}:{b:Brain;items:Obj[];groups?:[string|null,Obj[]][];o:Obj;v:ViewSpec}){
 const [selected,set]=useTabState<string|null|undefined>('group:'+o.id,undefined),[show,pick]=useState(false),[query,change]=useState(''),[page,turn]=useState(0);
 const {t}=useLanguage(),l=useLabel(),reload=useReload();
 const group=groups?.find(([key])=>key===selected);
 const works=useMemo(()=>(group?.[1]??items).filter(o=>o.type==='work'),[items,group]);
 const candidates=useMemo(()=>show&&groups?groups.map(([key])=>({key,label:groupLabel(b,o,v,key,t)})).filter(x=>x.label.toLowerCase().includes(query.toLowerCase())):[],[show,groups,b,o,v,t,query]);
 const part=pageSlice(candidates,page,40);
 return <Browse scope={b} items={works} shelf reload={reload}
  group={groups?.length?<><Pill title={(group?groupLabel(b,o,v,group[0],t):l('All','すべて'))+' ▾'} press={()=>{change('');turn(0);pick(true);}}/>
    {show?<Sheet title={t('Groups')} close={()=>pick(false)}>
     <Input label={l('Find a group','分類を検索')} value={query} change={value=>{change(value);turn(0);}}/>
     <Pill title={l('All','すべて')} active={!group} press={()=>{set(undefined);pick(false);}}/>
     <Pager page={part.page} pages={part.pages} change={turn}/>
     {part.visible.map(x=><Pill key={JSON.stringify(x.key)} active={selected===x.key} title={x.label} press={()=>{set(x.key);pick(false);}}/>)}
    </Sheet>:null}</>:null}
  render={(results,grid)=><Books b={b} works={results} grid={grid}/>}/>;
}
function Books({b,works,grid}:{b:Brain;works:Obj[];grid:boolean}){
 const {t}=useLanguage(),open=useOpenObject('shelf'),{width,fontScale}=useWindowDimensions(),c=useColors();
 const [measured,setMeasured]=useState(0),[showCovers,setShowCovers]=useTabState('covers',false),[page,setPage]=useTabState('books-page',0);
 const [previous,remember]=useState(works);
 if(previous!==works){remember(works);setPage(0);}
 const available=Math.min(measured||width-40,860);
 const cols=grid?Math.max(1,Math.min(6,Math.floor((available+12)/(110*Math.max(1,fontScale))))):1;
 const w=Math.max(1,Math.floor((available-(cols-1)*12)/cols));
 const l=useLabel();
 const size=showCovers?12:36,pages=Math.ceil(works.length/size),at=Math.min(page,pages-1);
 const hasCovers=!b.source.sessionOnly&&works.some(o=>o.content.some(c=>c.role==='cover'&&imageMediaType(c.media_type)));
 const visible=useMemo(()=>works.slice(at*size,(at+1)*size),[works,at,size]);
 const {root,layout}=useListAnchor('shelf-anchor',visible,grid);
 const {ref:pageRef,top:pageTop}=usePageStart();
 function turn(i:number){setPage(i);pageTop();}
 const controls=pages>1?<View style={{gap:5}}>
  <Copy muted size={13}>{at*size+1}–{Math.min((at+1)*size,works.length)} / {works.length}{l(' works','作品')}</Copy>
  <Pager page={at} pages={pages} change={turn}/>
 </View>:null;
 return <View ref={pageRef} collapsable={false} onLayout={e=>setMeasured(e.nativeEvent.layout.width)} style={{gap:12}}>
  {hasCovers?<Action label={showCovers?t('Hide book covers'):t('Show book covers')} onPress={()=>{setPage(Math.floor(at*size/(showCovers?36:12)));setShowCovers(!showCovers);}}/>:null}
  {controls}
  <View ref={root} collapsable={false} style={{flexDirection:'row',flexWrap:'wrap',gap:12,rowGap:grid?20:0}}>
   {visible.map(o=><Pressable key={o.id} accessibilityRole="button"
    onLayout={layout(o.id)}
    accessibilityLabel={[o.title,...workLabels(o.tags).sources,...workLabels(o.tags).leads].join(', ')}
    onPress={()=>open(o.id)} style={({pressed})=>({width:w,opacity:pressed?.7:1,gap:grid?7:14,
     flexDirection:grid?'column':'row',alignItems:grid?'stretch':'center',paddingVertical:grid?0:12,borderBottomWidth:grid?0:1,borderColor:c.line})}>
    <Cover b={b} o={o} width={grid?w:64} enabled={showCovers}/>
    <View style={{flexGrow:1,flexShrink:1,gap:4}}>
     <Text numberOfLines={grid?2:3} style={{color:c.fg,fontSize:grid?13:16,fontWeight:'500',lineHeight:grid?18:22}}>{o.title}</Text>
     <WorkLabels o={o} compact={grid}/>
     {o.status!=='active'?<Copy muted size={11}>{o.status}</Copy>:null}
    </View>
    {!grid?<Glyph name="chevron" size={16} color={c.muted}/>:null}
   </Pressable>)}
  </View>
  {controls}
 </View>;
}
function MissingItems({count}:{count:number}){
 const l=useLabel(),reload=useReload(),[expanded,set]=useState(false),c=useColors();
 const title=l('Unavailable collection items · '+count,count+'件の参照先が見つかりません');
 return <View style={{backgroundColor:c.fill,borderRadius:10,paddingHorizontal:12}}>
 <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}} onPress={()=>set(!expanded)} style={{...row,minHeight:46}}><Glyph name="broken" color={c.muted} size={17}/><Text style={{flex:1,fontSize:13,color:c.fg}}>{title}</Text><Glyph name={expanded?'close':'down'} size={17} color={c.muted}/></Pressable>
 {expanded?<><Copy muted size={13}>{l('Refresh after the links are repaired in the repository.','リポジトリの参照先を修正後、再読み込みしてください。')}</Copy><Action label={l('Reload','再読み込み')} onPress={reload}/></>:null}</View>;
}
function ReadingDocument({b,o,c,scale,title,workTitle,number,position,save,autoSave,bookmarkMode,done,ready}:{ready:(position:Position,path:string)=>void;workTitle:string;b:Brain;o:Obj;c:Content;scale:number;title:string;number:number;position:Position;save:(p:Position)=>void;autoSave?: (p:Position)=>void;bookmarkMode:boolean;done:()=>void}){const {t,language}=useLanguage();
 const r=useLoad(b.source.key+':'+o.id+':'+o.revision+':'+c.path+':'+position.edition+':'+position.chapter,()=>c.role==='chapter'?readChapter(b,o,position.edition,position.chapter):content(b,o,c));
 const model=useMemo(()=>r.value===undefined?undefined:documentModel(utf8(r.value),c.media_type==='text/markdown'?'markdown':'text'),[r.value,c.media_type]);
 useEffect(()=>{
   if(model?.status==='ready')ready(position,c.path);
 },[model,position,c.path,ready]);
 const [visible,setVisible]=useState(0);
 const [earlier,setEarlier]=useState(false),[limit,setLimit]=useState(40),lastAuto=useRef(position.anchor?position.anchor.hash+':'+position.anchor.occurrence:'');
 if(r.error)return <LoadError message={r.error} retry={r.retry}/>;if(!model)return <Skeleton/>;if(model.status!=='ready')return <Copy muted>{t("Document unavailable: ")}{model.status}</Copy>;
 const doc=model.document,anchor=position.anchor?.path===c.path?position.anchor:undefined,at=anchor?findParagraph(doc,anchor):undefined;
 const choices=bookmarkMode?paragraphChoices(doc):[];
 const start=Math.max(0,choices.findIndex(x=>x.paragraph===doc.paragraphs[visible])-1);
 const chooser=bookmarkMode?<Sheet title={t("Choose a paragraph")} close={done}><Copy muted size={12}>{t("Save a place to return to. Text is not changed.")}</Copy>{choices.slice(start,start+limit).map(({paragraph:p},i)=><Pressable key={p.anchor.hash+':'+p.anchor.occurrence} accessibilityRole="button" accessibilityLabel={t("Save paragraph ")+(start+i+1)} onPress={()=>{save({...position,anchor:{path:c.path,...p.anchor,...(p.headingId&&p.headingId.length<=128?{heading:p.headingId}:{})}});setEarlier(false);done();}} style={{paddingVertical:12,borderBottomWidth:1,borderColor:'#88888855'}}><Copy size={14}>{p.text.slice(0,180)}{p.text.length>180?'…':''}</Copy></Pressable>)}{choices.length>start+limit?<Action label={t("More paragraphs")} onPress={()=>setLimit(n=>n+40)}/>:null}{!choices.length?<Copy muted>{t("No top-level paragraphs available to bookmark.")}</Copy>:null}</Sheet>:null;
 const skip=titleOffset(doc.blocks[0],title);
 return <>{chooser}{anchor&&at===undefined?<Copy muted size={13}>{t("Saved paragraph unavailable. Showing this chapter from the beginning.")}</Copy>:null}{at!==undefined&&at>skip?<><Copy muted size={12}>{t("Saved reading position")}</Copy><Action label={earlier?t("Hide earlier text"):t("Show earlier text")} onPress={()=>setEarlier(v=>!v)}/></>:null}<MarkdownBlocks title={verticalTitle(title,number,language==='ja')} key={earlier?'all':'resume'} blocks={chapterBlocks(doc.blocks,workTitle,title,earlier?0:at??0)} scale={scale} source={{b,o,c}} onVisible={index=>{if(bookmarkMode)return;setVisible(index);if(!autoSave)return;const p=doc.paragraphs[index];if(!p)return;const k=p.anchor.hash+':'+p.anchor.occurrence;if(k===lastAuto.current)return;lastAuto.current=k;autoSave({...position,anchor:{path:c.path,...p.anchor,...(p.headingId&&p.headingId.length<=128?{heading:p.headingId}:{})}});}}/></>;
}
function Work({b,o,footer}:{b:Brain;o:Obj;footer:ReactNode}){const {t}=useLanguage();const [contents,toc]=useState(false),{p,fg}=useReadingStyle(),scale=p.scale,l=useLabel(),bus=useContext(ScrollContext);const c=useColors(),editions=list(o.data.editions),[selected,setSelected]=useState(''),[chapter,setChapter]=useState(''),[saved,setSaved]=useState<Position|null>(null),[reading,setReading]=useState<Position|null>(null),[loaded,setLoaded]=useState(false),[storageProblem,setStorageProblem]=useState(false),[notice,setNotice]=useState(''),[bookmark,setBookmark]=useState(false),[writing,setWriting]=useState(false);const key=readingKey(b,o),generation=useRef(0),mounted=useRef(false);
 useEffect(()=>{let live=true;mounted.current=true;const task=key?loadReading(key).then(decodePosition):Promise.resolve(privatePosition(b,o));task.then(position=>{if(live)setSaved(position);}).catch(()=>{if(live){setStorageProblem(true);setNotice('Saved reading position could not be loaded.');}}).finally(()=>{if(live)setLoaded(true);});return()=>{live=false;mounted.current=false;};},[key,b,o]);
 const [undoMark,setUndoMark]=useState<Position|null>(null),[marked,setMarked]=useState<Position|null>(null),[undo,setUndo]=useState<Position|null>(null);
 const markKey=key?key+'.bookmark':null;
 const arrival=useRef<ReturnType<typeof chapterArrival>|null>(null);
 const [markError,setMarkError]=useState('');
 useEffect(()=>{
   let live=true;
   const task=markKey?loadReading(markKey).then(decodePosition):Promise.resolve(privatePosition(b,o,true));
   void task.then(value=>{if(live)setMarked(value);},()=>{if(live)setMarkError('Saved reading position could not be loaded.');});
   return ()=>{live=false;};
 },[markKey,b,o]);
 function updateMark(value:Position|null){
   setMarkError('');
   if(!markKey){
     if(value&&!savePrivatePosition(b,o,value,true)){setMarkError('Could not record the session position.');return;}
     if(!value)clearPrivatePosition(b,o,true);
     setMarked(value);return;
   }
   const task=value?saveReading(markKey,JSON.stringify(value)):clearReading(markKey);
   void task.then(()=>{if(mounted.current)setMarked(value);},()=>{if(mounted.current)setMarkError('Could not save reading position on this device.');});
 }
 const [receipt,acknowledge]=useState(0);
 useEffect(()=>{
   if(!receipt)return;
   const timer=setTimeout(()=>acknowledge(0),2200);
   return ()=>clearTimeout(timer);
 },[receipt]);
 function persist(p:Position,move=true,manual=false){
   if(move){arrival.current=null;setUndo(null);setReading(p);acknowledge(0);}
   const g=++generation.current;
   function savedPosition(){
     if(!mounted.current||generation.current!==g)return;
     setSaved(p);setStorageProblem(false);setNotice('');
     if(manual)acknowledge(g);
   }
   if(!key){
     if(!b.source.sessionOnly||savePrivatePosition(b,o,p))savedPosition();
     else setNotice('Could not record the session position.');
     return;
   }
   const value=JSON.stringify(p);
   if(utf8(value).length>2048){setWriting(false);setStorageProblem(true);setNotice('Reading position too large to save.');return;}
   setWriting(true);
   void saveReading(key,value).then(savedPosition,()=>{
     if(mounted.current&&generation.current===g){
       setStorageProblem(true);setNotice('Could not save reading position on this device.');
     }
   }).finally(()=>{if(mounted.current&&generation.current===g)setWriting(false);});
 }
 const openShelf=useOpenShelf();
 const showDetails=useCallback(()=>{
   arrival.current=null;
   setChapter('');
   setBookmark(false);
   toc(false);
   acknowledge(0);
   bus?.jump(null,0);
 },[bus]);
 function enter(editionId:string,chapterId:string,p?:Position){
   if(!loaded)return;
   setNotice('');acknowledge(0);bus?.jump(null,0);
   setSelected(editionId);setChapter(chapterId);setBookmark(false);
   const next=p??chapterPosition(b,o,editionId,chapterId);
   arrival.current=next?chapterArrival(next):null;
   setReading(next);
   if(!next)setNotice('Chapter unavailable or stale.');
 }
 function ready(position:Position,path:string){
   if(!arrival.current?.(position,path,primary.length))return;
   arrival.current=null;
   setUndo(null);
   persist(position,false);
 }
 function forget(){setUndo(saved);if(!key){clearPrivatePosition(b,o);setSaved(null);setNotice('Saved position cleared.');return;}const g=++generation.current;setWriting(true);void clearReading(key).then(()=>{if(mounted.current){setSaved(null);setStorageProblem(false);if(generation.current===g)setNotice('Saved position cleared.');}},()=>{if(mounted.current&&generation.current===g)setNotice('Could not clear saved position.');}).finally(()=>{if(mounted.current&&generation.current===g)setWriting(false);});}
 const pinned=marked?resolvePosition(b,o,marked):null;
 const resume=saved?resolvePosition(b,o,saved):null;
 const edition=chooseEdition(editions,selected,resume?.kind==='ready'?resume.position.edition:undefined);if(!edition)return <Copy muted>{t("No editions")}</Copy>;const chapters=list(edition.chapters),ch=chapters.find(x=>x.id===chapter),target=ch&&(ch.path!==undefined?o:canonical(b,str(ch.object)));const pos=chapters.findIndex(x=>x.id===chapter);const primary=target&&ch?chapterTexts(target,ch):[];
 const canResume=resume?.kind==='ready'&&resume.position.edition===edition.id;
 const locations={saved:resume?.kind==='ready'?resume.position:null,marked:pinned?.kind==='ready'?pinned.position:null};
 function caption(at:Position){
   const ed=editions.find(e=>e.id===at.edition);
   return ed?[ed.title,list(ed.chapters).find(x=>x.id===at.chapter)?.title].filter(Boolean).join(' · '):'';
 }
 function resumeReading(){if(resume?.kind==='ready')enter(resume.position.edition,resume.position.chapter,resume.position);}
 if(ch)return <ReaderPage singleText={primary.length===1} menu={{
   title:o.title,index:pos,count:chapters.length,onBack:showDetails,shelf:openShelf,
   contents:()=>toc(true),move:index=>enter(str(edition.id),str(chapters[index].id)),
   bookmark:primary.length===1?()=>setBookmark(true):undefined,
   options:<ReadingOptions position={primary.length===1?{sessionOnly:!key}:undefined}/>,
 }}>
  <ChapterNavigation onBack={showDetails}/>
  {markError||notice?<Text accessibilityRole="alert" style={{color:c.fg,backgroundColor:c.fill,padding:12,borderRadius:10}}>{t(markError||notice)}</Text>:receipt?
    <View pointerEvents="none" style={{position:'absolute',top:0,zIndex:3,alignSelf:'center',maxWidth:'96%',backgroundColor:c.accent,paddingHorizontal:16,paddingVertical:9,borderRadius:16}}>
      <Text accessibilityLiveRegion="polite" style={{color:c.onAccent,fontSize:13}}>{t(key?'Reading position saved.':'Position is available only in this session.')}</Text>
    </View>:null}
  {contents?<BookContents editions={editions} edition={str(edition.id)} chapter={chapter} {...locations} close={()=>toc(false)} enter={enter}/>:null}
  {!p.vertical?<View style={{gap:10,paddingVertical:12}}><Text style={{color:fg,opacity:.72,fontSize:12}}>{str(edition.title)} · {t("Chapter")} {pos+1} / {chapters.length}</Text><Text accessibilityRole="header" style={{color:fg,fontSize:25*scale,lineHeight:34*scale,fontWeight:'500',fontFamily:'serif'}}>{str(ch.title)}</Text></View>:null}
  {target&&current(b,target)&&reading?<>{primary.map(c=><ReadingDocument workTitle={o.title} number={pos+1} key={reading.edition+':'+reading.chapter+':'+target.id+':'+target.revision+':'+c.path+':'+(reading.anchor?.hash??'start')+':'+(reading.anchor?.occurrence??0)} b={b} o={target} c={c} scale={scale} title={str(ch.title)} position={reading} ready={ready} save={next=>{bus?.jump(null,0);updateMark(next);persist(next,true,true)}} autoSave={p.autoSave&&primary.length===1&&!bookmark?p=>persist(p,false):undefined} bookmarkMode={bookmark} done={()=>setBookmark(false)}/>)}{!bookmark&&ch.path===undefined?target.content.filter(c=>c.role!=='chapter'&&!primary.includes(c)).map(c=><Copy key={c.path} muted size={13}>{c.path} · {c.media_type}{t(" — preview unsupported")}</Copy>):null}
  {!bookmark&&reading.anchor?<Action label={t("Start of chapter")} onPress={()=>{bus?.jump(null,0);persist({...reading,anchor:undefined},true,true);}}/>:null}
  {primary.length!==1?<Copy muted size={12}>{t("Paragraph bookmarks require one primary text file.")}</Copy>:null}
  </>:<Copy muted>{t("Chapter unavailable or stale.")}</Copy>}
 </ReaderPage>;
 return <><View style={{flexDirection:'row',alignItems:'center',gap:18}}><Cover b={b} o={o} width={112}/><View style={{flex:1,gap:8}}><Copy muted size={13}>{typeof o.data.shelf==='string'?o.data.shelf:t("Work")}</Copy><Text style={{color:c.fg,fontSize:21,fontWeight:'500'}}>{o.title}</Text><Copy muted size={13}>{str(edition.title)} · {chapters.length} {t('chapters')}</Copy>{!loaded?<Copy muted size={12}>{t("Loading saved position…")}</Copy>:chapters[0]?<Pressable accessibilityRole="button" accessibilityLabel={t(canResume?"Continue reading":"Start reading")} onPress={canResume?resumeReading:()=>enter(str(edition.id),str(chapters[0].id))} style={{backgroundColor:c.accent,borderRadius:8,padding:12,alignItems:'center'}}><Text style={{color:c.onAccent,fontWeight:'600'}}>{t(canResume?"Continue reading":"Start reading")}</Text></Pressable>:null}</View></View><WorkLabels o={o}/>{writing?null:resume?.kind==='ready'?<View style={{gap:6}}><Copy muted size={12}>{t(key?(resume.position.anchor?'Saved paragraph':'Saved chapter'):'Session position')} · {caption(resume.position)}</Copy>
 {canResume?<Action label={l('Start reading from the beginning','最初から読む')} onPress={()=>{if(chapters[0])enter(str(edition.id),str(chapters[0].id));}}/>
   :<Action label={t('Continue reading')+' · '+caption(resume.position)} onPress={resumeReading}/>}
 </View>:resume?.kind==='changed'?<View style={{gap:6}}><Copy muted size={13}>{t("The saved chapter has changed. The original paragraph cannot be restored safely.")}</Copy><Action label={t("Restart saved chapter")} onPress={()=>enter(resume.position.edition,resume.position.chapter,resume.position)}/></View>:resume?.kind==='unavailable'?<Copy muted size={13}>{t("The saved edition or chapter is unavailable. Choose an edition and chapter explicitly.")}</Copy>:null} {marked?<View style={{gap:6}}>
  {pinned?.kind==='ready'?<Action label={l('Go to bookmark','しおりから読む')+' · '+caption(marked)} onPress={()=>enter(marked.edition,marked.chapter,marked)}/>:<Copy muted>{t('The saved edition or chapter is unavailable. Choose an edition and chapter explicitly.')}</Copy>}
  <Pill title={l('Remove bookmark','しおりを外す')} press={()=>{setUndoMark(marked);updateMark(null);}}/>
 </View>:undoMark?<Pill title={l('Restore bookmark','しおりを元に戻す')} press={()=>{updateMark(undoMark);setUndoMark(null);}}/>:null}
 {undo&&!saved&&!writing?<Pill title={l('Undo clear','読書位置を元に戻す')} press={()=>{persist(undo,false);setUndo(null);}}/>:null}
 {saved||storageProblem?<Action label={t("Clear saved position")} onPress={forget}/>:null}{writing?<Copy muted size={12}>{t("Saving reading position…")}</Copy>:markError||notice?<Copy muted size={12}>{t(markError||notice)}</Copy>:null}{o.summary?<Copy>{o.summary}</Copy>:null}{editions.length>1?<><SectionTitle>{t("Editions")}</SectionTitle><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{editions.map(e=><Action key={str(e.id)} label={(e.id===edition.id?'✓ ':'')+str(e.title)} onPress={()=>{setSelected(str(e.id));setChapter('');}}/>)}</View></>:null}
 <BookContents key={str(edition.id)} editions={editions} edition={str(edition.id)}
   {...locations} enter={enter} disabled={!loaded}/>
 {footer}</>;}
export function CategoryLinks({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const ids=b.taxonomy.ids(o),missing=b.taxonomy.missingAssignments.has(o.id);if(!ids.length&&!missing)return null;return <View style={{gap:4}}>{missing?<Copy muted>{t('Unavailable category')}</Copy>:null}<SectionTitle>{t("Categories")}</SectionTitle>{b.taxonomy.ordered(ids).map(c=><ObjectLink key={c.id} o={c} compact/>)}</View>;}
export function CategoryDetail({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage(),l=useLabel();
 const [recursive,setRecursive]=useState(true),c=useColors();const members=b.taxonomy.members(o.id,recursive),items=[...b.objects.values()].filter(a=>a.status==='active'&&members.has(a.id)).sort((a,b)=>cmp(a.title,b.title)||cmp(a.id,b.id));
 const {topics,entities,records}=categorySections(b,items);
 const [showEntities,toggleEntities]=useState(false),[showRecords,toggleRecords]=useState(false);
 const children=b.taxonomy.ordered(b.taxonomy.children.get(o.id)??[]),parents=b.taxonomy.ordered(b.taxonomy.parents.get(o.id)??[]);
 return <><Heading>{o.title}</Heading><Copy muted size={13}>{t("Category")}{o.status==='active'?'':' · '+o.status}</Copy>{o.summary?<Copy>{o.summary}</Copy>:null}{!current(b,o)?<Copy muted>{t("Category metadata is stale.")}</Copy>:null}
 {b.taxonomy.incomplete?<Copy muted>{l('Some category links are missing. Counts may be incomplete.','一部のカテゴリが参照切れのため、件数に含まれない項目があります。')}</Copy>:null}
 {parents.length?<View><SectionTitle>{t("Broader categories")}</SectionTitle><Objects items={parents} compact/></View>:null}
 {children.length?<View><SectionTitle detail={String(children.length)}>{t("Subcategories")}</SectionTitle><Objects items={children} compact/></View>:null}
 <View style={{gap:8}}><SectionTitle detail={String(topics.length)}>{t("Knowledge")}</SectionTitle><Pressable accessibilityRole="button" accessibilityLabel={recursive?t("Show direct assignments"):t("Include descendants")} onPress={()=>setRecursive(v=>!v)} style={{backgroundColor:c.fill,borderRadius:8,padding:10,minHeight:44,justifyContent:'center',alignSelf:'flex-start',maxWidth:'100%'}}><Text style={{color:c.fg,fontSize:12}}>{recursive?t("With descendants"):t("Direct only")}</Text></Pressable></View><Copy muted size={12}>{t("Active objects · ")}{recursive?t("includes subcategories"):t("direct assignments only")}</Copy><Objects items={topics}/>
 {entities.length?<><Pill title={l('Entities','Entity一覧')+' · '+entities.length} active={showEntities} press={()=>toggleEntities(x=>!x)}/>
 {showEntities?<Objects graph key={String(recursive)} items={entities} collectionId={o.id+':entities:'+recursive}/>:null}</>:null}
 {records.length?<><Pill title={l('Events and configurations','履歴・構成')+' · '+records.length} active={showRecords} press={()=>toggleRecords(x=>!x)}/>
 {showRecords?<Objects items={records} collectionId={o.id+':records'}/>:null}</>:null}
 {current(b,o)?<BodyList b={b} o={o} title={o.title}/>:null}</>;
}
function groupLabel(b:Brain,o:Obj,v:ViewSpec,key:string|null,t:(s:string)=>string){if(v.projection!==undefined&&list(o.data.projections??[]).find(p=>p.id===v.projection)?.group_by==='category'){if(key===null)return t('No recorded classification');const cat=b.taxonomy.categories.get(key);if(!cat)throw Error('Unavailable category');return cat.title+(cat.status==='active'?'':' · '+cat.status);}return key??t('Unclassified');}
// Keep overlapping groups bounded in the rendered tree, not in query semantics.
function GroupedItems({b,o,v,groups,total}:{b:Brain;o:Obj;v:ViewSpec;groups:[string|null,Obj[]][];total:number}){const {t}=useLanguage();
 const [page,setPage]=useState(0),size=4,count=Math.max(1,Math.ceil(groups.length/size)),at=Math.min(page,count-1);
 return <><Copy muted size={12}>{total}{t(" unique objects · ")}{groups.length}{t(" groups")}{v.projection!==undefined&&list(o.data.projections??[]).find(p=>p.id===v.projection)?.group_by==='category'?t(' · categories may overlap'):''}</Copy>{groups.slice(at*size,(at+1)*size).map(([key,group])=><View key={key===null?'none':'group:'+key} style={{gap:10}}><SectionTitle detail={String(group.length)}>{groupLabel(b,o,v,key,t)}</SectionTitle><Objects items={group}/></View>)}{count>1?<View style={{gap:8}}><Copy muted size={12}>{t("Groups")} {at*size+1}–{Math.min((at+1)*size,groups.length)} / {groups.length}</Copy><View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{at>0?<Action label={t("Previous groups")} onPress={()=>setPage(at-1)}/>:null}{at+1<count?<Action label={t("Next groups")} onPress={()=>setPage(at+1)}/>:null}</View></View>:null}{!groups.length?<Copy muted>{t("No matching objects.")}</Copy>:null}</>;
}
function Gallery({b,items}:{b:Brain;items:Obj[]}){
 const {t}=useLanguage(),{entries,limited}=useMemo(()=>galleryEntries(b,items),[b,items]);
 return entries.length?<MediaList b={b} entries={entries} limited={limited} gallery/>:<><Copy muted>{t("No supported images in this view.")}</Copy><Objects items={items}/></>;
}
export function ViewPanel({b,o,index,projectionId}:{b:Brain;o:Obj;index:number;projectionId?:string}){const {t}=useLanguage();const l=useLabel();
 if(!current(b,o))return <Copy muted>{t('Derived collection is stale.')}</Copy>;
 if(b.taxonomy.missingFilters.has(o.id))return <Copy muted>{l('Unavailable category filter','絞り込みに使うカテゴリが見つかりません。')}</Copy>;
 const raw=projectionId?projectionView(o,projectionId):views(o)[index];
 const v=raw?expandView(o,raw):undefined;
 const resolved=projectionItems(b,o,v??{kind:'list'});
 const partial=resolved.missing||resolved.partialCategories;
 return <>
 {!projectionId&&v?.kind==='list'?<TopicShortcuts key={o.id} b={b} o={o}/>:null}
 {resolved.matched>resolved.items.length?<Copy muted>{l('View limited to the first '+resolved.items.length+' of '+resolved.matched+' items.',resolved.matched+'件のうち、先頭の'+resolved.items.length+'件を表示しています。')}</Copy>:null}
 {resolved.missing?<MissingItems count={resolved.missing}/>:null}
 {resolved.partialCategories?<Copy muted>{l('Category links are incomplete','カテゴリの参照切れがあります。')}</Copy>:null}
 {partial&&v&&['comparison','metric','rollup-chart','chart','table','map','route'].includes(v.kind)?<Copy muted>{l('This view requires complete collection data.','データが不足しているため集計できません。')}</Copy>
 :partial&&!resolved.items.length?<Copy muted>{l('No remaining items to display.','参照切れのため表示できる項目がありません。')}</Copy>
 :<CollectionContent b={b} o={o} v={v} index={index} resolved={resolved}/>}</>;
}
function CollectionContent({b,o,index,v,resolved}:{b:Brain;o:Obj;index:number;v?:ViewSpec;resolved:ReturnType<typeof projectionItems>}){
 const {t}=useLanguage(),{items}=resolved;
 if(v?.kind==='list'&&!resolved.groups&&items.length&&items.every(x=>occurrence(x).kind==='run'))
   return <RunEvents b={b} items={items} render={rows=><Objects key={rows[0]?.id+':'+rows.length} collectionId={o.id} items={rows}/>}/>;
 if(!v||v.kind==='summary'||v.kind==='list'){
   if(v&&resolved.groups)return <GroupedItems b={b} o={o} v={v} groups={resolved.groups} total={items.length}/>;
   const key=JSON.stringify([o.id,v?.id,v?.projection]);
   return <Objects graph={b.features.includes(GRAPH)} key={key} collectionId={key} items={items}/>;
 }
 if(v.kind==='table')return <TablePages key={o.id+':'+index} b={b} o={o} v={v}/>;if(['comparison','chart','metric','rollup-chart','map','route'].includes(v.kind))return <DataView b={b} o={o} v={v} index={index}/>;if(v.kind==='bookshelf')return <Shelf b={b} items={items} groups={resolved.groups} v={v} o={o}/>;if(v.kind==='gallery')return <Gallery b={b} items={items}/>;if(v.kind==='timeline')return <Timeline b={b} items={items} v={v}/>;if(v.kind==='tree')return <Tree b={b} items={items}/>;if(v.kind==='document')return <>{items.map(a=><Card key={a.id}><ObjectLink o={a}/>{current(b,a)?<BodyList b={b} o={a}/>:<Copy muted>{t("Stale derived content.")}</Copy>}</Card>)}</>;return <><Copy muted>{t("View")} “{v.kind}” {t("is not supported; showing its collection.")}</Copy><Objects items={items}/></>;}
function Collection({b,o}:{b:Brain;o:Obj}){
 const {t}=useLanguage(),vs=views(o);
 const [i,setI]=useState(()=>Math.max(0,vs.findIndex(v=>v.id===o.data.default_view)));
 return <>
 {vs.length>1?<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>
 {vs.map((v,j)=><Pill key={j} title={typeof v.label==='string'?v.label:t(v.kind)} active={i===j} press={()=>setI(j)}/>)}
 </ScrollView>:null}
 <ViewBoundary key={i}><ViewPanel b={b} o={o} index={i}/></ViewBoundary></>;
}
export function Page({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();return <>{list(o.data.sections).map(sec=><Card key={str(sec.id)}><SectionTitle>{str(sec.label)}</SectionTitle><ViewBoundary>{typeof sec.object==='string'?(()=>{const target=canonical(b,sec.object);return target&&!['collection','page'].includes(target.type)?<><ObjectLink o={target}/></>:<Copy muted>{t("Unavailable section.")}</Copy>;})():(()=>{const target=canonical(b,str(sec.collection));if(!target||target.type!=='collection')return <Copy muted>{t("Unavailable collection.")}</Copy>;const i=views(target).findIndex(v=>v.id===sec.view);return i<0?<Copy muted>{t("Unavailable view.")}</Copy>:<ViewPanel b={b} o={target} index={i}/>;})()}</ViewBoundary></Card>)}</>;}
function MetadataDetails({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const r=useLoad(b.source.key+':full:'+o.id,()=>fullObject(b,o));return <Card><Copy muted size={13}>{o.id} · {o.type} · revision {o.revision} · {o.status}</Copy>{o.type==='work'?o.content.filter(c=>c.role!=='chapter').map(c=><Copy key={c.path} muted size={13}>{c.path} · {c.media_type}</Copy>):null}{r.error?<Copy muted>{t(r.error)}</Copy>:r.value?.raw.provenance!==undefined?<Copy size={13}>{JSON.stringify(r.value.raw.provenance,null,2)}</Copy>:!r.value?<Copy muted>{t("Loading metadata…")}</Copy>:null}</Card>;}
function FullDetail({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const [details,setDetails]=useState(false);const article=o.content.length>0&&!entityKind(o)&&!occurrence(o).kind;const graph=b.features.includes(GRAPH)&&current(b,o)?<GraphPanel key={b.source.key+':'+o.id} b={b} o={o}/>:null;const reference=current(b,o)?<ReferenceDetails key={b.source.key+':'+o.id} b={b} o={o}/>:null;const footer=<>{o.type==='work'?<RecipePanel b={b} o={o}/>:null}{article||o.type==='work'||b.taxonomy.categories.has(o.id)?reference:null}{article||o.type==='work'||b.taxonomy.categories.has(o.id)?graph:null}<MediaPanel b={b} o={o}/><MediaPanel b={b} o={o} pdf/><CategoryLinks b={b} o={o}/><Related b={b} o={o}/><Action label={details?t("Hide details"):t("Details")} onPress={()=>setDetails(v=>!v)}/>{details?<MetadataDetails b={b} o={o}/>:null}</>;
 if(b.taxonomy.categories.has(o.id))return <><CategoryDetail b={b} o={o}/>{footer}</>;
 if(o.type==='work'&&current(b,o))return <>{o.status!=='active'?<Copy muted size={13}>{o.status}</Copy>:null}<Work b={b} o={o} footer={footer}/></>;
 return <><Heading>{o.title}</Heading>{typeof o.raw.updated_at==="string"&&o.content.length?<Copy muted size={12}>{o.raw.updated_at.slice(0,10)}</Copy>:null}{o.status!=='active'?<Copy muted size={13}>{o.status}</Copy>:null}{o.summary?<Copy>{o.summary}</Copy>:null}{o.tags.length?<Copy muted size={13}>{o.tags.join(' · ')}</Copy>:null}<ViewBoundary key={b.source.key+':'+o.id+':blueprint'}><BlueprintPanel b={b} o={o}/></ViewBoundary><ViewBoundary key={o.id+':profiles'}><RecipePanel b={b} o={o}/><ModelPanel b={b} o={o}/></ViewBoundary>{o.type!=='collection'?<TopicShortcuts key={o.id} b={b} o={o}/>:null}{current(b,o)&&occurrence(o).kind==='run'?<EventMap key={o.id} b={b} o={o}/>:null}{article?null:<>{reference}{graph}</>}{!current(b,o)?<Card><Copy muted>{t("Derived data is stale; current content is not displayed.")}</Copy></Card>:o.type==='page'?<Page b={b} o={o}/>:o.type==='collection'?<Collection b={b} o={o}/>:o.type==='dataset'?<Dataset b={b} o={o}/>:<BodyList b={b} o={o} title={o.title}/>}{footer}</>;}


export function ObjectDetail({b,o}:{b:Brain;o:Obj}){const r=useLoad(b.source.key+':detail:'+o.id,()=>detailObject(b,o));if(r.error)return <LoadError message={r.error} retry={r.retry}/>;if(!r.value)return <Skeleton/>;return <FullDetail b={b} o={r.value}/>;}
