import {ActivityView} from './activity-view';
import * as Clipboard from 'expo-clipboard';
import {ReadingOptions,Prose,useReadingStyle} from './reading-style';
import {QuietRow} from './design';
import {Browse} from './browse';
import {SheetHost,Sheet,Skeleton,Icon,Input,Pill,useLabel,row,wrap} from './controls';
import {useLibrary} from './session';
import {chapterTexts,readChapter,workLabels} from './chapters';
import {PdfPreview,pdfPreviewEnabled} from './pdf-view';
import {GeographicView} from './geographic-view';
import {hierarchy} from './hierarchy';
import {privatePosition,savePrivatePosition,clearPrivatePosition} from './private-reading-session';
import {timelineRows,formatTimelineDate} from './timeline';
import {paragraphImages} from './markdown-media';
import {galleryEntries,type GalleryEntry} from './gallery';
import {Image} from 'expo-image';
import {loadImage,imageMediaType,canPreviewImage} from './media';
import {useLanguage,LocalText} from './language';
import { Component,createContext,useContext,useEffect,useMemo,useState,useRef,type ReactNode,type RefObject,type ComponentRef } from 'react';
import { View,Text,Pressable,ScrollView,useWindowDimensions,type LayoutChangeEvent } from 'react-native';
import {useOpenObject} from './tab-history-context';
import { documentModel,type Inline,type Block } from '../core/reader-content';
import { canonical,content,current,dict,list,str,utf8,views,fullObject,cmp,type Brain,type Content,type Obj,type View as ViewSpec } from './model';
import { dataTable,datasetView,metric,type Column } from './dataset';
import {expandView,projectionItems,projectionView} from './projections';
import {readingKey,decodePosition,chapterPosition,resolvePosition,paragraphChoices,findParagraph,type Position} from './reading-position';
import {visibleParagraph,type ParagraphLayout} from './reading-scroll';
import {loadReading,saveReading,clearReading} from './reading-persistence';

import {Glyph,SectionTitle,useColors,type GlyphName} from './design';
import {ColumnChart,MetricValue} from './chart';
export {useColors} from './design';
export function Copy({children,muted=false,size=16}:{children:ReactNode;muted?:boolean;size?:number}){const c=useColors();return <Text selectable style={{color:muted?c.muted:c.fg,fontSize:size,lineHeight:size*1.45}}>{children}</Text>;}
export function Heading({children}:{children:ReactNode}){const c=useColors();return <Text accessibilityRole="header" style={{color:c.fg,fontSize:30,fontWeight:'600',letterSpacing:-.8,marginBottom:2}}>{children}</Text>;}
type ScrollListener=(top:number,height:number)=>void;
type ScrollBus={jump(node:ComponentRef<typeof View>|null,offset:number):void;subscribe(fn:ScrollListener):()=>void};
const ScrollContext=createContext<ScrollBus|null>(null);
export function Screen({children}:{children:ReactNode}){
 const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
 const c=useColors(),viewport=useRef<ComponentRef<typeof View>>(null),listeners=useRef(new Set<ScrollListener>()),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),last=useRef(0),generation=useRef(0);
 const bus=useMemo<ScrollBus>(()=>({jump(node,offset){
   if(!node){scroll.current?.scrollTo({y:0,animated:false});return;}
   viewport.current?.measureInWindow((_x,top)=>node.measureInWindow((_left,y)=>{
    scroll.current?.scrollTo({y:Math.max(0,last.current+y-top+offset-12),animated:false});
   }));
  },subscribe(fn){listeners.current.add(fn);return()=>{listeners.current.delete(fn);};}}),[]);
 useEffect(()=>()=>{generation.current++;if(timer.current!==undefined)clearTimeout(timer.current);},[]);
 return <SheetHost><View ref={viewport} collapsable={false} style={{flex:1,minHeight:0}}><ScrollContext.Provider value={bus}><ScrollView ref={scroll} style={{flex:1,minHeight:0,backgroundColor:c.bg}} contentContainerStyle={{paddingHorizontal:20,paddingTop:18,gap:18,maxWidth:900,width:'100%',alignSelf:'center',paddingBottom:32}} keyboardShouldPersistTaps="handled" scrollEventThrottle={100} onScroll={event=>{
  const y=event.nativeEvent.contentOffset.y;if(!Number.isFinite(y)||Math.abs(y-last.current)<1)return;last.current=y;
  if(timer.current!==undefined)clearTimeout(timer.current);const g=++generation.current;if(!listeners.current.size)return;
  const pending=[...listeners.current];timer.current=setTimeout(()=>{viewport.current?.measureInWindow((_x,top,_w,height)=>{if(g!==generation.current)return;for(const fn of pending)if(listeners.current.has(fn))fn(top,height);});},650);
 }}>{children}</ScrollView></ScrollContext.Provider></View></SheetHost>;
}
export function Card({children}:{children:ReactNode}){const c=useColors();return <View style={{borderTopColor:c.line,borderTopWidth:1,paddingVertical:16,gap:12}}>{children}</View>;}
export function Action({label,onPress}:{label:string;onPress:()=>void}){const c=useColors();return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed})=>({minHeight:44,justifyContent:'center',paddingVertical:10,paddingHorizontal:14,backgroundColor:pressed?c.line:c.fill,borderRadius:9})}><Text style={{color:c.accent,fontSize:15,fontWeight:'500'}}>{label}</Text></Pressable>;}
function typeIcon(type:string):GlyphName{return type==='work'?'book':type==='collection'||type==='project'?'folder':type==='dataset'?'chart':type==='page'?'grid':'document';}
export function ObjectLink({o,compact=false,record}:{record?:()=>void;o:Obj;compact?:boolean}){const {t:tType}=useLanguage(),c=useColors(),open=useOpenObject();return <Pressable accessibilityRole="button" accessibilityLabel={o.title} onPress={()=>{record?.();open(o.id)}} style={({pressed})=>({flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:1,borderColor:c.line,paddingVertical:compact?9:12,minHeight:compact?44:54,backgroundColor:pressed?c.fill:c.bg})}><View style={{width:29,alignItems:'center'}}><Glyph name={typeIcon(o.type)} color={c.muted} size={23}/></View><View style={{flex:1,gap:4}}><Text style={{color:c.fg,fontSize:16,fontWeight:'500'}} numberOfLines={2}>{o.title}</Text>{record?<Copy muted size={12}>{tType(o.type)} · {String(o.raw.updated_at??'').slice(0,10)}</Copy>:o.summary&&!compact?<Text numberOfLines={1} style={{color:c.muted,fontSize:13,lineHeight:18}}>{o.summary}</Text>:null}{o.status!=='active'?<Copy muted size={12}>{o.status}</Copy>:null}</View><Glyph name="chevron" color={c.muted} size={15}/></Pressable>;}
export function Objects({items,compact=false,record}:{record?:()=>void;items:Obj[];compact?:boolean}){const {t}=useLanguage();const [limit,setLimit]=useState(50);return items.length?<View>{items.slice(0,limit).map(o=><ObjectLink key={o.id} o={o} compact={compact} record={record}/>)}{items.length>limit?<Action label={t("Show more · ")+limit+' / '+items.length} onPress={()=>setLimit(v=>v+50)}/>:null}</View>:<Copy muted>{t("No matching objects.")}</Copy>;}
export class ViewBoundary extends Component<{children:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return {failed:true};}render(){return this.state.failed?<Copy muted><LocalText message="Invalid or unsupported content. Return to the list."/></Copy>:this.props.children;}}
function useLoad<T>(key:string,load:()=>Promise<T>){const [result,setResult]=useState<{key:string;value?:T;error?:string}>({key:''});useEffect(()=>{let live=true;load().then(value=>{if(live)setResult({key,value});},e=>{if(live)setResult({key,error:e instanceof Error?e.message:'Unavailable'});});return()=>{live=false;};/* key identifies immutable snapshot and request */ // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);return result.key===key?result:{key};}
function PngImage({b,o,c}:{b:Brain;o:Obj;c:Content}){
 const {t}=useLanguage();const [failed,setFailed]=useState(false);
 const [result,setValue]=useState<{source:Brain;object:Obj;file:Content;value:Awaited<ReturnType<typeof loadImage>>}>();
 const value=result?.source===b&&result.object===o&&result.file===c?result.value:undefined;
 useEffect(()=>{let live=true;const signal=b.source.mediaSession;const close=()=>{live=false;setValue(undefined);setFailed(true);};signal?.addEventListener('abort',close,{once:true});
 if(canPreviewImage(b))void loadImage(b,o,c).then(v=>{if(live&&canPreviewImage(b))setValue({source:b,object:o,file:c,value:v});},()=>{if(live)setFailed(true);});else close();
 return()=>{live=false;signal?.removeEventListener('abort',close);};
 },[b,o,c]);
 if(!canPreviewImage(b)||failed)return <Copy muted>{t("Image preview unavailable.")}</Copy>;
 if(!value)return <Copy muted>{t("Loading…")}</Copy>;
 return <><Image source={{uri:value.uri}} cachePolicy="none" autoplay={false} contentFit="contain" accessibilityLabel={c.path} style={{width:'100%',height:Math.max(80,Math.min(400,320*value.height/value.width))}} onError={()=>setFailed(true)}/><Copy muted size={12}>{value.width} × {value.height}</Copy></>;
}
function PdfPanel({b,o}:{b:Brain;o:Obj}){
 const {t}=useLanguage(),[selected,setSelected]=useState<string|null>(null);
 const files=o.content.filter(c=>c.media_type==='application/pdf'&&['primary','attachment'].includes(c.role));
 if(!files.length||b.invalid||!current(b,o))return null;
 if(b.source.sessionOnly||!pdfPreviewEnabled||!b.source.readBytes)return <Card><Copy muted>{t('PDF preview unavailable.')}</Copy></Card>;
 const active=files.find(c=>c.path===selected);
 return <Card><SectionTitle>{t('PDF previews')}</SectionTitle><Copy muted size={12}>{t('Experimental PDF preview · trusted test documents only.')}</Copy>{files.slice(0,20).map(c=><Action key={c.path} label={t(selected===c.path?'Close PDF: ':'Open PDF: ')+c.path} onPress={()=>setSelected(v=>v===c.path?null:c.path)}/>)}{active?<PdfPreview key={active.path} b={b} o={o} c={active}/>:null}</Card>;
}
function MediaPanel({b,o}:{b:Brain;o:Obj}){
 const {t}=useLanguage();const [selected,setSelected]=useState<string|null>(null),[limit,setLimit]=useState(20);
 const images=o.content.filter(c=>imageMediaType(c.media_type)&&['primary','attachment','cover'].includes(c.role));
 if(!images.length||b.invalid||!current(b,o))return null;
 if(!canPreviewImage(b))return <Card><SectionTitle>{t("Image previews")}</SectionTitle><Copy muted>{t("Image preview unavailable for this source.")}</Copy></Card>;
 const active=images.find(c=>c.path===selected);
 return <Card><SectionTitle>{t("Image previews")}</SectionTitle>{images.slice(0,limit).map(c=><Action key={c.path} label={(selected===c.path?t("Hide image: "):t("Preview image: "))+c.path} onPress={()=>setSelected(v=>v===c.path?null:c.path)}/>)}{images.length>limit?<Action label={t("Show more · ")+limit+' / '+images.length} onPress={()=>setLimit(v=>v+20)}/>:null}{active?<PngImage key={active.path} b={b} o={o} c={active}/>:null}</Card>;
}
function Inlines({items}:{items:Inline[]}){const {t}=useLanguage();return <>{items.map((a,i)=>a.kind==='text'||a.kind==='code'?<Text key={i}>{a.text}</Text>:a.kind==='break'?<Text key={i}>{'\n'}</Text>:a.kind==='image'?<Text key={i}>{a.alt?'['+t('Image: ')+a.alt+']':'['+t('Image')+']'}</Text>:<Text key={i} style={a.kind==='strong'?{fontWeight:'bold'}:a.kind==='emphasis'?{fontStyle:'italic'}:undefined}><Inlines items={'children' in a?a.children:[]}/></Text>)}</>;}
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
 <Blocks blocks={blocks} scale={scale} media={media} outline={{root,mark:(i,y)=>positions.current.set(i,y)}}/>
 {headings.length>1?<Pill title={t('Contents')} press={()=>set(true)}/>:null}
 </>;
}
function Related({b,o}:{b:Brain;o:Obj}){
 const {t}=useLanguage(),l=useLabel(),open=useOpenObject(),c=useColors();
 const [show,set]=useState(false),[preview,select]=useState<Obj>(),[q,change]=useState(''),[limit,more]=useState(30);
 const [mode,filter]=useState(0);
 const links=useMemo(()=>{
 const out=o.relations.filter(r=>!(b.taxonomy.categories.has(o.id)&&r.type==='part_of')).map(r=>({item:canonical(b,r.target),kind:r.type,direction:1}));
 const incoming=[...b.objects.values()].filter(x=>x.status==='active'&&x.id!==o.id&&x.relations.some(r=>r.type!=='part_of'&&canonical(b,r.target)?.id===o.id));
 return [...out,...incoming.map(item=>({item,kind:'',direction:2}))];
 },[b,o]);
 if(!links.length)return null;
 const results=links.filter(x=>(!mode||x.direction===mode)&&(!q||x.item?.title.toLowerCase().includes(q.toLowerCase())));
 const broken=links.filter(x=>!x.item).length;
 return <View style={{gap:8}}>
 {broken<links.length?<Pill title={t('Related knowledge')+' · '+(links.length-broken)} press={()=>{select(undefined);set(true);}}/>:null}
 {broken?<View style={row}><Glyph name="broken" size={18} color={c.muted}/><Copy muted size={13}>{t('Unavailable reference')} · {broken}</Copy></View>:null}
 {show?<Sheet title={t('Related knowledge')} close={()=>preview?select(undefined):set(false)}>
 {preview?<><SectionTitle>{preview.title}</SectionTitle>
 {preview.summary?<Copy>{preview.summary}</Copy>:null}
 {preview.tags.length?<Copy muted size={13}>{preview.tags.join(' · ')}</Copy>:null}
 <Pill wide active title={l('Open article','記事を開く')} press={()=>{set(false);open(preview.id);}}/>
 <Pill title={l('Back to list','一覧に戻る')} press={()=>select(undefined)}/></>:<>
 {links.length>6?<Input label={l('Search related items','関連知識を検索')} value={q} change={change}/>:null}
 {links.some(x=>x.direction===2)?<View style={wrap}>
 {[l('All','すべて'),l('References','参照先'),l('Referenced by','参照元')].map((title,i)=><Pill key={i} title={title} active={mode===i} press={()=>filter(i)}/>)}</View>:null}
 <Copy muted size={12}>{results.length+t(' results')}</Copy>
 {results.slice(0,limit).map(({item,kind,direction},i)=>item?<QuietRow key={i} icon={typeIcon(item.type)}
 label={item.title} detail={[direction===2?l('Referenced by','参照元'):kind,item.summary].filter(Boolean).join(' · ')} onPress={()=>select(item)}/>
 :<Copy key={i} muted>{kind} · {t('Unavailable reference')}</Copy>)}
 {results.length>limit?<Pill title={t('Show more · ')+limit} press={()=>more(limit+30)}/>:null}
 </>}</Sheet>:null}
 </View>;
}

function MarkdownBlocks({blocks,scale,source,onVisible,title,tap}:{blocks:Block[];title?:string;tap?:()=>void;scale:number;source?:MediaContext;onVisible?:(index:number)=>void}){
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
 return <Prose blocks={blocks} paragraph={paragraph} onVisible={index=>{locate(index);onVisible?.(index);}} title={title} tap={tap}><Blocks blocks={blocks} scale={scale} media={media} tracking={tracking} prose/></Prose>;
}
function MarkdownTable({block,scale}:{block:Extract<Block,{kind:'table'}>;scale:number}){const c=useColors();const width=Math.max(112,Math.min(220,144*scale));return <ScrollView horizontal style={{maxWidth:'100%',alignSelf:'stretch'}}><View style={{borderWidth:1,borderColor:c.line,borderRadius:6,overflow:'hidden'}}>{block.rows.map((row,i)=><View key={i} style={{flexDirection:'row',borderTopWidth:i?1:0,borderColor:c.line,backgroundColor:i===0?c.fill:c.bg}}>{row.map((cell,j)=><View key={j} style={{width,padding:10,borderLeftWidth:j?1:0,borderColor:c.line}}><Text selectable style={{color:c.fg,fontSize:14*scale,lineHeight:21*scale,fontWeight:i===0?'600':'400',textAlign:block.align[j]??'left'}}><Inlines items={cell}/></Text></View>)}</View>)}</View></ScrollView>;}
function Blocks({blocks,scale=1,media,tracking,outline,prose}:{blocks:Block[];scale?:number;media?:InlineMedia;tracking?:ScrollTracking;prose?:boolean;outline?:{root:ScrollTracking['root'];mark:(i:number,y:number)=>void}}){const c=useColors(),style=useReadingStyle();return <View ref={tracking?.root??outline?.root} collapsable={!tracking&&!outline} style={{gap:15}}>{blocks.map((b,i)=>{if(b.kind==='heading')return <Text key={i} onLayout={outline?e=>outline.mark(i,e.nativeEvent.layout.y):undefined} accessibilityRole="header" style={{color:prose?style.fg:c.fg,fontSize:(b.heading.level===1?26:20)*scale,fontWeight:'600',lineHeight:(b.heading.level===1?33:27)*scale}}><Inlines items={b.inlines}/></Text>;if(b.kind==='paragraph')return <View key={i} onLayout={tracking?event=>tracking.layout(b.paragraphIndex,event):undefined} style={{gap:8}}><Text selectable style={prose?style.font:{color:c.fg,fontSize:17*scale,lineHeight:29*scale}}><Inlines items={b.inlines}/></Text>{media?<ParagraphImages media={media} block={b}/>:null}</View>;if(b.kind==='table')return <MarkdownTable key={i} block={b} scale={scale}/>;if(b.kind==='code')return <CodeBlock key={i} text={b.text} scale={scale}/>;if(b.kind==='quote')return <View key={i} style={{borderLeftWidth:3,borderColor:c.line,paddingLeft:12}}><Blocks blocks={b.blocks} scale={scale} media={media} prose={prose}/></View>;if(b.kind==='list')return <View key={i} style={{gap:6}}>{b.items.map((item,j)=><View key={j} style={{flexDirection:'row',gap:8}}><Copy>{b.ordered?String(b.start+j)+'.':'•'}</Copy><View style={{flex:1}}><Blocks blocks={item} scale={scale} media={media} prose={prose}/></View></View>)}</View>;return <View key={i} style={{height:1,backgroundColor:c.line}}/>;})}</View>;}
export function Document({text,markdown=true,scale=1,title,source}:{text:string;markdown?:boolean;scale?:number;title?:string;source?:MediaContext}){const {t}=useLanguage();const m=useMemo(()=>documentModel(utf8(text),markdown?'markdown':'text'),[text,markdown]);if(m.status!=='ready')return <Copy muted>{t("Document unavailable: ")}{m.status}</Copy>;const first=m.document.blocks[0];const blocks=title&&first?.kind==='heading'&&first.heading.level===1&&first.heading.text.normalize('NFC').trim()===title.normalize('NFC').trim()?m.document.blocks.slice(1):m.document.blocks;return <Article blocks={blocks} scale={scale} source={source}/>;}
function Body({b,o,c,scale=1,title}:{b:Brain;o:Obj;c:Content;scale?:number;title?:string}){const {t}=useLanguage();const r=useLoad(b.source.key+':'+o.id+':'+o.revision+':'+c.path,()=>content(b,o,c));if(r.error)return <Copy muted>{t(r.error)}</Copy>;if(r.value===undefined)return <Skeleton/>;return <Document text={r.value} markdown={c.media_type==='text/markdown'} scale={scale} title={title} source={{b,o,c}}/>;}
function BodyList({b,o,scale=1,title}:{b:Brain;o:Obj;scale?:number;title?:string}){const {t}=useLanguage();return <>{o.content.map((c,i)=>c.role==='primary'&&['text/markdown','text/plain'].includes(c.media_type)?<Body key={c.path} b={b} o={o} c={c} scale={scale} title={i===0?title:undefined}/>:<Copy key={c.path} muted size={13}>{c.path} · {c.media_type}{t(" — preview unsupported (metadata only)")}</Copy>)}</>;}
function Table({columns,rows,offset=0,total=rows.length}:{columns:Column[];rows:string[][];offset?:number;total?:number}){const {t}=useLanguage();const c=useColors();return <><ScrollView horizontal><View>{[columns.map(x=>x.name+(x.unit?' ('+x.unit+')':'')),...rows.slice(0,100)].map((r,i)=><View key={i} style={{flexDirection:'row',backgroundColor:i===0?c.bg:c.surface}}>{r.map((v,j)=><View key={j} style={{width:140,padding:8,borderBottomWidth:1,borderRightWidth:1,borderColor:c.line}}><Copy size={13}>{v||'—'}</Copy></View>)}</View>)}</View></ScrollView><Copy muted size={12}>{offset?String(offset+1)+'–':''}{offset+Math.min(rows.length,100)} / {total}{t(" rows · empty cells are null")}</Copy></>;}
function TablePages({b,o,v}:{b:Brain;o:Obj;v?:ViewSpec}){
 const {t}=useLanguage(), [offset,setOffset]=useState(0);
 const window={offset,limit:100};
 const r=useLoad([b.source.key,o.id,v?.id,v?.dataset,offset].join(':'),()=>v?datasetView(b,o,v,window):dataTable(b,o,window));
 const data=r.value;
 return <>{r.error?<Copy muted>{t(r.error)}</Copy>:data?<Table {...data}/>:<Copy muted>{t('Loading data…')}</Copy>}
 <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
 {offset>0?<Action label={t('Previous rows')} onPress={()=>setOffset(Math.max(0,offset-100))}/>:null}
 {data?.nextOffset!=null?<Action label={t('Next rows')} onPress={()=>setOffset(data.nextOffset!)}/>:null}
 </View></>;
}
function DataView({b,o,v,index}:{b:Brain;o:Obj;v:ViewSpec;index:number}){const {t}=useLanguage();const r=useLoad(b.source.key+':'+o.id+':'+index+':'+String(v.projection??v.id??v.kind),()=>datasetView(b,o,v));if(r.error)return <Copy muted>{t(r.error)}</Copy>;if(!r.value)return <Copy muted>{t("Loading data…")}</Copy>;if(r.value.nextOffset!==null)return <Copy muted>{t('This view requires complete collection data.')}</Copy>;const {columns,rows}=r.value;if(v.kind==='map'||v.kind==='route')return <GeographicView rows={rows} columns={columns} spec={v}/>;if(v.kind==='comparison')return <Table columns={columns} rows={rows}/>;if(v.kind==='metric'){const m=metric(rows,columns,str(v.field),str(v.operation));return <MetricValue value={m.value} unit={m.unit} label={t(String(v.operation))+' · '+String(v.field)} note={m.count+' / '+m.rows+t(' non-null rows')}/>;}if(v.kind==='rollup-chart'){
  const geo=o.data.views?views(o).find(x=>x.dataset===v.dataset&&(x.kind==='map'||x.kind==='route')):undefined;
  return <ActivityView rows={rows} columns={columns} v={v} geo={geo}/>;
 }const x=columns.findIndex(c=>c.name===v.x),y=columns.findIndex(c=>c.name===v.y);if(x<0||y<0||!['integer','number'].includes(columns[y].type))return <Copy muted>{t("Unsupported chart columns")}</Copy>;const items=rows.map(row=>({label:row[x]||'—',value:row[y]!==''&&Number.isFinite(Number(row[y]))?Number(row[y]):null}));return <ColumnChart items={items} unit={columns[y].unit} title={columns[y].name+t(' by ')+columns[x].name}/>;}
function Dataset({b,o}:{b:Brain;o:Obj}){return <TablePages b={b} o={o}/>;}
const coverColors=[['#334b49','#d9e1ca'],['#715446','#f1dfc5'],['#40546d','#e0e9ef'],['#625c70','#ede5ee'],['#776d49','#faf1d8'],['#39433e','#dbe5da']];
function TextCover({o,width}:{o:Obj;width:number}){const {t}=useLanguage();const color=coverColors[Array.from(o.id).reduce((n,ch)=>n+ch.charCodeAt(0),0)%coverColors.length],shelf=typeof o.data.shelf==='string'?o.data.shelf:t('Work');return <View style={{width,aspectRatio:2/3,backgroundColor:color[0],borderRadius:4,overflow:'hidden',padding:Math.max(8,width*.095),justifyContent:'space-between'}}><View style={{position:'absolute',left:0,top:0,bottom:0,width:4,backgroundColor:'#00000022'}}/><Text numberOfLines={1} style={{color:color[1],fontSize:Math.max(8,width*.08),letterSpacing:1.2,textTransform:'uppercase'}}>{shelf}</Text><View style={{gap:8}}><View style={{height:1,width:'36%',backgroundColor:color[1]}}/><Text numberOfLines={4} style={{fontFamily:'serif',fontSize:Math.max(13,width*.15),lineHeight:Math.max(17,width*.19),fontWeight:'500',color:color[1]}}>{o.title}</Text></View><View style={{alignSelf:'flex-end',borderWidth:1,borderColor:color[1],borderRadius:30,width:width*.25,height:width*.25,opacity:.65,justifyContent:'center',alignItems:'center'}}><View style={{height:1,width:'100%',backgroundColor:color[1],transform:[{rotate:'-35deg'}]}}/></View></View>;}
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
 const [selected,set]=useState<string|null|undefined>(),[show,pick]=useState(false),[query,change]=useState(''),[limit,more]=useState(40);
 const {t}=useLanguage(),l=useLabel(),reload=useReload();
 const group=groups?.find(([key])=>key===selected);
 const works=useMemo(()=>(group?.[1]??items).filter(o=>o.type==='work'),[items,group]);
 const candidates=show?groups?.map(([key])=>({key,label:groupLabel(b,o,v,key,t)})).filter(x=>x.label.toLowerCase().includes(query.toLowerCase())):[];
 return <Browse scope={b} items={works} shelf reload={reload}
  group={groups?.length?<><Pill title={(group?groupLabel(b,o,v,group[0],t):l('All','すべて'))+' ▾'} press={()=>{change('');more(40);pick(true);}}/>
    {show?<Sheet title={t('Groups')} close={()=>pick(false)}>
     <Input label={l('Find a group','分類を検索')} value={query} change={change}/>
     <Pill title={l('All','すべて')} active={!group} press={()=>{set(undefined);pick(false);}}/>
     {candidates?.slice(0,limit).map(x=><Pill key={JSON.stringify(x.key)} active={selected===x.key} title={x.label} press={()=>{set(x.key);pick(false);}}/>)}
     {(candidates?.length??0)>limit?<Pill title={t('Show more · ')+limit} press={()=>more(limit+40)}/>:null}
    </Sheet>:null}</>:null}
  render={(results,grid)=><Books b={b} works={results} grid={grid}/>}/>;
}
function Books({b,works,grid}:{b:Brain;works:Obj[];grid:boolean}){
 const {t}=useLanguage(),open=useOpenObject(),{width,fontScale}=useWindowDimensions(),c=useColors();
 const [measured,setMeasured]=useState(0),[showCovers,setShowCovers]=useState(false),[page,setPage]=useState(0);
 const [previous,remember]=useState(works);
 if(previous!==works){remember(works);setPage(0);}
 const available=Math.min(measured||width-40,860);
 const cols=grid?Math.max(1,Math.min(6,Math.floor((available+12)/(110*Math.max(1,fontScale))))):1;
 const w=Math.max(1,Math.floor((available-(cols-1)*12)/cols));
 const size=showCovers?12:36,pages=Math.ceil(works.length/size),at=Math.min(page,pages-1);
 const hasCovers=!b.source.sessionOnly&&works.some(o=>o.content.some(c=>c.role==='cover'&&imageMediaType(c.media_type)));
 const root=useRef<ComponentRef<typeof View>>(null),bus=useContext(ScrollContext);
 function turn(i:number){setPage(i);bus?.jump(root.current,0);}
 return <View ref={root} collapsable={false} onLayout={e=>setMeasured(e.nativeEvent.layout.width)} style={{gap:12}}>
  {hasCovers?<Action label={showCovers?t('Hide book covers'):t('Show book covers')} onPress={()=>{setPage(Math.floor(at*size/(showCovers?36:12)));setShowCovers(!showCovers);}}/>:null}
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:12,rowGap:grid?20:0}}>
   {works.slice(at*size,(at+1)*size).map(o=><Pressable key={o.id} accessibilityRole="button"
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
  {pages>1?<View style={wrap}>
   {at>0?<Action label={t('Previous covers')} onPress={()=>turn(at-1)}/>:null}
   <Copy muted size={12}>{at+1} / {pages}</Copy>
   {at+1<pages?<Action label={t('Next covers')} onPress={()=>turn(at+1)}/>:null}
  </View>:null}
 </View>;
}
function MissingItems({count}:{count:number}){
 const l=useLabel(),reload=useReload(),[expanded,set]=useState(false),c=useColors();
 const title=l('Unavailable collection items · '+count,count+'件の参照先が見つかりません');
 return <View style={{backgroundColor:c.fill,borderRadius:10,paddingHorizontal:12}}>
 <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}} onPress={()=>set(!expanded)} style={{...row,minHeight:46}}><Glyph name="broken" color={c.muted} size={17}/><Text style={{flex:1,fontSize:13,color:c.fg}}>{title}</Text><Glyph name={expanded?'close':'down'} size={17} color={c.muted}/></Pressable>
 {expanded?<><Copy muted size={13}>{l('Refresh after the links are repaired in the repository.','リポジトリの参照先を修正後、再読み込みしてください。')}</Copy><Action label={l('Reload','再読み込み')} onPress={reload}/></>:null}</View>;
}
function ReadingDocument({b,o,c,scale,title,position,save,autoSave,bookmarkMode,done,tap}:{tap:()=>void;b:Brain;o:Obj;c:Content;scale:number;title:string;position:Position;save:(p:Position)=>void;autoSave?: (p:Position)=>void;bookmarkMode:boolean;done:()=>void}){const {t}=useLanguage();
 const r=useLoad(b.source.key+':'+o.id+':'+o.revision+':'+c.path+':'+position.edition+':'+position.chapter,()=>c.role==='chapter'?readChapter(b,o,position.edition,position.chapter):content(b,o,c));
 const model=useMemo(()=>r.value===undefined?undefined:documentModel(utf8(r.value),c.media_type==='text/markdown'?'markdown':'text'),[r.value,c.media_type]);
 const [earlier,setEarlier]=useState(false),[limit,setLimit]=useState(40),lastAuto=useRef(position.anchor?position.anchor.hash+':'+position.anchor.occurrence:'');
 if(r.error)return <Copy muted>{t(r.error)}</Copy>;if(!model)return <Copy muted>{t("Loading…")}</Copy>;if(model.status!=='ready')return <Copy muted>{t("Document unavailable: ")}{model.status}</Copy>;
 const doc=model.document,anchor=position.anchor?.path===c.path?position.anchor:undefined,at=anchor?findParagraph(doc,anchor):undefined;
 const choices=bookmarkMode?paragraphChoices(doc):[];
 if(bookmarkMode)return <><SectionTitle>{t("Choose a paragraph")}</SectionTitle><Copy muted size={12}>{t("Save a place to return to. Text is not changed.")}</Copy>{choices.slice(0,limit).map(({paragraph:p},i)=><Pressable key={p.anchor.hash+':'+p.anchor.occurrence} accessibilityRole="button" accessibilityLabel={t("Save paragraph ")+(i+1)} onPress={()=>{save({...position,anchor:{path:c.path,...p.anchor,...(p.headingId&&p.headingId.length<=128?{heading:p.headingId}:{})}});setEarlier(false);done();}} style={{paddingVertical:12,borderBottomWidth:1,borderColor:'#88888855'}}><Copy size={14}>{p.text.slice(0,180)}{p.text.length>180?'…':''}</Copy></Pressable>)}{choices.length>limit?<Action label={t("More paragraphs")} onPress={()=>setLimit(n=>n+40)}/>:null}{!choices.length?<Copy muted>{t("No top-level paragraphs available to bookmark.")}</Copy>:null}</>;
 const first=doc.blocks[0],skip=first?.kind==='heading'&&first.heading.level===1&&first.heading.text.normalize('NFC').trim()===title.normalize('NFC').trim()?1:0;
 return <>{anchor&&at===undefined?<Copy muted size={13}>{t("Saved paragraph unavailable. Showing this chapter from the beginning.")}</Copy>:null}{at!==undefined&&at>skip?<><Copy muted size={12}>{t("Saved reading position")}</Copy><Action label={earlier?t("Hide earlier text"):t("Show earlier text")} onPress={()=>setEarlier(v=>!v)}/></>:null}<MarkdownBlocks title={title} tap={tap} key={earlier?'all':'resume'} blocks={doc.blocks.slice(earlier?skip:Math.max(skip,at??skip))} scale={scale} source={{b,o,c}} onVisible={autoSave?index=>{const p=doc.paragraphs[index];if(!p)return;const k=p.anchor.hash+':'+p.anchor.occurrence;if(k===lastAuto.current)return;lastAuto.current=k;autoSave({...position,anchor:{path:c.path,...p.anchor,...(p.headingId&&p.headingId.length<=128?{heading:p.headingId}:{})}});}:undefined}/></>;
}
function Work({b,o,footer}:{b:Brain;o:Obj;footer:ReactNode}){const {t}=useLanguage();const [minimal,hide]=useState(false),{p,update}=useReadingStyle(),scale=p.scale,l=useLabel(),bus=useContext(ScrollContext),[query,change]=useState('');const c=useColors(),editions=list(o.data.editions),[selected,setSelected]=useState(''),[chapter,setChapter]=useState(''),[saved,setSaved]=useState<Position|null>(null),[reading,setReading]=useState<Position|null>(null),[loaded,setLoaded]=useState(false),[storageProblem,setStorageProblem]=useState(false),[notice,setNotice]=useState(''),[bookmark,setBookmark]=useState(false),[autoScroll,setAutoScroll]=useState(false),[writing,setWriting]=useState(false);const key=readingKey(b,o),generation=useRef(0),mounted=useRef(false);
 useEffect(()=>{let live=true;mounted.current=true;const task=key?loadReading(key).then(decodePosition):Promise.resolve(privatePosition(b,o));task.then(position=>{if(live)setSaved(position);}).catch(()=>{if(live){setStorageProblem(true);setNotice('Saved reading position could not be loaded.');}}).finally(()=>{if(live)setLoaded(true);});return()=>{live=false;mounted.current=false;};},[key,b,o]);
 function persist(p:Position,move=true){if(move)setReading(p);setNotice('');if(!key){if(!b.source.sessionOnly||savePrivatePosition(b,o,p)){setSaved(p);setNotice('Position is available only in this session.');}else setNotice('Could not record the session position.');return;}const value=JSON.stringify(p);if(utf8(value).length>2048){setStorageProblem(true);setNotice('Reading position too large to save.');return;}const g=++generation.current;setWriting(true);void saveReading(key,value).then(()=>{if(mounted.current){setSaved(p);setStorageProblem(false);if(generation.current===g)setNotice('Reading position saved.');}},()=>{if(mounted.current&&generation.current===g){setStorageProblem(true);setNotice('Could not save reading position on this device.');}}).finally(()=>{if(mounted.current&&generation.current===g)setWriting(false);});}
 function enter(editionId:string,chapterId:string,p?:Position){if(!loaded)return;hide(false);bus?.jump(null,0);setSelected(editionId);setChapter(chapterId);setBookmark(false);const next=p??chapterPosition(b,o,editionId,chapterId);if(next)persist(next);else{setReading(null);setNotice('Chapter unavailable or stale.');}}
 function forget(){if(!key){clearPrivatePosition(b,o);setSaved(null);setNotice('Saved position cleared.');return;}const g=++generation.current;setWriting(true);void clearReading(key).then(()=>{if(mounted.current){setSaved(null);setStorageProblem(false);if(generation.current===g)setNotice('Saved position cleared.');}},()=>{if(mounted.current&&generation.current===g)setNotice('Could not clear saved position.');}).finally(()=>{if(mounted.current&&generation.current===g)setWriting(false);});}
 const edition=editions.find(e=>e.id===selected)??editions[0];if(!edition)return <Copy muted>{t("No editions")}</Copy>;const chapters=list(edition.chapters),ch=chapters.find(x=>x.id===chapter),target=ch&&(ch.path!==undefined?o:canonical(b,str(ch.object)));const pos=chapters.findIndex(x=>x.id===chapter),resume=saved?resolvePosition(b,o,saved):null;const primary=target&&ch?chapterTexts(target,ch):[];
 if(ch)return <View style={{gap:12,width:'100%',maxWidth:600,alignSelf:'center'}}>{!minimal||!p.vertical||bookmark?(<View style={{flexDirection:'row',alignItems:'center',gap:8,borderBottomWidth:1,borderColor:c.line,paddingBottom:8}}><Pressable accessibilityRole="button" accessibilityLabel={t("Contents")} onPress={()=>{setChapter('');setBookmark(false);bus?.jump(null,0);}} style={{minHeight:44,minWidth:44,justifyContent:'center',alignItems:'center',gap:2}}><Glyph name="layers" size={20} color={c.muted}/><Text style={{color:c.muted,fontSize:10}}>{t('Contents')}</Text></Pressable><Text numberOfLines={1} style={{flex:1,textAlign:'center',color:c.muted,fontSize:12}}>{o.title}</Text>{primary.length===1?<Icon name="bookmark" active={bookmark} label={bookmark?t('Cancel bookmark'):t('Bookmark paragraph')} press={()=>setBookmark(!bookmark)}/>:null}<ReadingOptions/><Pressable accessibilityRole="button" accessibilityLabel={t("Decrease text size")} onPress={()=>update({scale:Math.max(.8,scale-.1)})} style={{minHeight:44,minWidth:44,justifyContent:'center',alignItems:'center'}}><Text style={{color:c.fg,fontSize:15}}>A−</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={t("Increase text size")} onPress={()=>update({scale:Math.min(1.8,scale+.1)})} style={{minHeight:44,minWidth:44,justifyContent:'center',alignItems:'center'}}><Text style={{color:c.fg,fontSize:17}}>A+</Text></Pressable></View>):null}
  {!p.vertical||bookmark?<View style={{gap:10,paddingVertical:12}}><Copy muted size={12}>{str(edition.title)} · {t("Chapter")} {pos+1} / {chapters.length}</Copy><Text accessibilityRole="header" style={{color:c.fg,fontSize:25*scale,lineHeight:34*scale,fontWeight:'500',fontFamily:'serif'}}>{str(ch.title)}</Text></View>:null}
  {target&&current(b,target)&&reading?<>{primary.map(c=><ReadingDocument tap={()=>hide(v=>!v)} key={reading.edition+':'+reading.chapter+':'+target.id+':'+target.revision+':'+c.path+':'+(reading.anchor?.hash??'start')+':'+(reading.anchor?.occurrence??0)} b={b} o={target} c={c} scale={scale} title={str(ch.title)} position={reading} save={persist} autoSave={autoScroll&&primary.length===1&&!bookmark?p=>persist(p,false):undefined} bookmarkMode={bookmark} done={()=>setBookmark(false)}/>)}{!bookmark?target.content.filter(c=>c.role!=='chapter'&&!primary.includes(c)).map(c=><Copy key={c.path} muted size={13}>{c.path} · {c.media_type}{t(" — preview unsupported")}</Copy>):null}
  {!minimal||!p.vertical||bookmark?<>{p.vertical?<Copy muted size={12}>{t("Chapter")} {pos+1} / {chapters.length}</Copy>:null}<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{primary.length!==1?<Copy muted size={12}>{t("Paragraph bookmarks require one primary text file.")}</Copy>:null}{primary.length===1&&!bookmark?<Action label={autoScroll?t(key?'Disable automatic position saving':'Disable session position tracking'):t(key?'Enable automatic position saving':'Enable session position tracking')} onPress={()=>setAutoScroll(v=>!v)}/>:null}{reading.anchor&&!bookmark?<Action label={t("Start of chapter")} onPress={()=>{persist({...reading,anchor:undefined});}}/>:null}</View>{writing?<Copy muted size={12}>{t("Saving reading position…")}</Copy>:notice?<Copy muted size={12}>{t(notice)}</Copy>:null}</>:null}
  </>:<Copy muted>{t("Chapter unavailable or stale.")}</Copy>}<View style={{borderTopWidth:1,borderColor:c.line,paddingTop:14,flexDirection:'row',justifyContent:'space-between',gap:8}}>{pos>0?<Action label={t("Previous chapter")} onPress={()=>enter(str(edition.id),str(chapters[pos-1].id))}/>:<View/>}{pos<chapters.length-1?<Action label={t("Next chapter")} onPress={()=>enter(str(edition.id),str(chapters[pos+1].id))}/>:<Action label={t("Back to contents")} onPress={()=>setChapter('')}/>}</View></View>;
 return <><View style={{flexDirection:'row',alignItems:'center',gap:18}}><Cover b={b} o={o} width={112}/><View style={{flex:1,gap:8}}><Copy muted size={13}>{typeof o.data.shelf==='string'?o.data.shelf:t("Work")}</Copy><Text style={{color:c.fg,fontSize:21,fontWeight:'500'}}>{o.title}</Text><Copy muted size={13}>{editions.length} {t(editions.length===1?'edition':'editions')} · {chapters.length} {t('chapters')}</Copy>{!loaded?<Copy muted size={12}>{t("Loading saved position…")}</Copy>:chapters[0]?<Pressable accessibilityRole="button" accessibilityLabel={t("Start reading")} onPress={()=>enter(str(edition.id),str(chapters[0].id))} style={{backgroundColor:c.accent,borderRadius:8,padding:12,alignItems:'center'}}><Text style={{color:c.onAccent,fontWeight:'600'}}>{t("Start reading")}</Text></Pressable>:null}</View></View><WorkLabels o={o}/>{writing?null:resume?.kind==='ready'?<View style={{gap:6}}><Action label={t("Continue reading")} onPress={()=>enter(resume.position.edition,resume.position.chapter,resume.position)}/><Copy muted size={12}>{t(key?(resume.position.anchor?'Saved paragraph':'Saved chapter'):'Session position')} · {String(list(o.data.editions).find(e=>e.id===resume.position.edition)?.title??'')}</Copy></View>:resume?.kind==='changed'?<View style={{gap:6}}><Copy muted size={13}>{t("The saved chapter has changed. The original paragraph cannot be restored safely.")}</Copy><Action label={t("Restart saved chapter")} onPress={()=>enter(resume.position.edition,resume.position.chapter,resume.position)}/></View>:resume?.kind==='unavailable'?<Copy muted size={13}>{t("The saved edition or chapter is unavailable. Choose an edition and chapter explicitly.")}</Copy>:null}{saved||storageProblem?<Action label={t("Clear saved position")} onPress={forget}/>:null}{writing?<Copy muted size={12}>{t("Saving reading position…")}</Copy>:notice?<Copy muted size={12}>{t(notice)}</Copy>:null}{o.summary?<Copy>{o.summary}</Copy>:null}<SectionTitle>{t("Editions")}</SectionTitle><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{editions.map(e=><Action key={str(e.id)} label={(e.id===edition.id?'✓ ':'')+str(e.title)} onPress={()=>{setSelected(str(e.id));setChapter('');}}/>)}</View><SectionTitle detail={String(chapters.length)}>{t("Contents")}</SectionTitle><Input label={l('Find a chapter','章名を検索')} value={query} change={change}/><View>{chapters.map((x,i)=>!str(x.title).toLowerCase().includes(query.toLowerCase())?null:<Pressable accessibilityRole="button" accessibilityLabel={str(x.title)} accessibilityState={{disabled:!loaded}} disabled={!loaded} key={str(x.id)} onPress={()=>enter(str(edition.id),str(x.id))} style={{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:13,borderBottomWidth:1,borderColor:c.line}}><Text style={{color:c.muted,fontSize:13,width:24}}>{String(i+1).padStart(2,'0')}</Text><Text style={{flex:1,color:c.fg,fontSize:16}}>{saved?.edition===edition.id&&saved?.chapter===x.id?"✓  ":""}{str(x.title)}</Text><Glyph name="chevron" size={16} color={c.muted}/></Pressable>)}</View>{footer}</>;}
function Timeline({b,v,items}:{b:Brain;v:ViewSpec;items:Obj[]}){const {t,language}=useLanguage();const subject=typeof v.history_of==='string'?canonical(b,v.history_of):undefined,h=subject?dict(subject.raw.history??{}):null;if(h&&(h.mode==='none'||h.mode==='snapshot'))return <><Copy muted>{t("Only current state is retained.")}</Copy>{subject?<ObjectLink o={subject}/>:null}</>;const timed=timelineRows(items,v);if(!timed)return <><Copy muted>{t('Timeline date field unavailable. Showing the collection instead.')}</Copy><Objects items={items}/></>;return <><Copy muted size={12}>{h?String(h.mode??'unknown'):t('Coverage unknown')} · {timed.rows.length}/{timed.total}{t(" dated objects")}</Copy>{timed.rows.map(({object,date})=><View key={object.id}><Copy muted size={12}>{formatTimelineDate(date,language)}</Copy><ObjectLink o={object}/></View>)}</>;}
function Tree({items,b}:{items:Obj[];b:Brain}){const {t}=useLanguage(),c=useColors(),[limit,setLimit]=useState(100);const h=useMemo(()=>hierarchy(b,items),[b,items]);return <><Copy muted size={12}>{h.unique} / {h.total} {t('Tree objects')} · {h.roots} {t('Tree roots')}</Copy>{h.detached?<Copy muted size={12}>{t('Tree contains detached or cyclic components.')}</Copy>:null}{h.limited?<Copy muted size={12}>{t('Tree coverage is limited by depth or row budget.')}</Copy>:null}{h.rows.slice(0,limit).map((r,i)=><View key={r.object.id+':'+i} style={{marginLeft:Math.min(r.depth,6)*12,borderLeftWidth:r.depth?1:0,borderColor:c.line,paddingLeft:r.depth?8:0}}>{r.kind!=='node'?<Copy muted size={12}>{t(r.kind==='cycle'?'Cycle link':'Repeated link')}</Copy>:null}<ObjectLink o={r.object} compact/></View>)}{h.rows.length>limit?<Action label={t('Show more · ')+limit+' / '+h.rows.length} onPress={()=>setLimit(n=>n+100)}/>:null}{!h.rows.length?<Copy muted>{t('No matching objects.')}</Copy>:null}</>;}

export function CategoryLinks({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const ids=b.taxonomy.ids(o),missing=b.taxonomy.missingAssignments.has(o.id);if(!ids.length&&!missing)return null;return <View style={{gap:4}}>{missing?<Copy muted>{t('Unavailable category')}</Copy>:null}<SectionTitle>{t("Categories")}</SectionTitle>{b.taxonomy.ordered(ids).map(c=><ObjectLink key={c.id} o={c} compact/>)}</View>;}
export function CategoryDetail({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage(),l=useLabel();
 const [recursive,setRecursive]=useState(true),c=useColors();const members=b.taxonomy.members(o.id,recursive),items=[...b.objects.values()].filter(a=>a.status==='active'&&members.has(a.id)).sort((a,b)=>cmp(a.title,b.title)||cmp(a.id,b.id));
 const children=b.taxonomy.ordered(b.taxonomy.children.get(o.id)??[]),parents=b.taxonomy.ordered(b.taxonomy.parents.get(o.id)??[]);
 return <><Heading>{o.title}</Heading><Copy muted size={13}>{t("Category")}{o.status==='active'?'':' · '+o.status}</Copy>{o.summary?<Copy>{o.summary}</Copy>:null}{!current(b,o)?<Copy muted>{t("Category metadata is stale.")}</Copy>:null}
 {b.taxonomy.incomplete?<Copy muted>{l('Some category links are missing. Counts may be incomplete.','一部のカテゴリが参照切れのため、件数に含まれない項目があります。')}</Copy>:null}
 {parents.length?<View><SectionTitle>{t("Broader categories")}</SectionTitle><Objects items={parents} compact/></View>:null}
 {children.length?<View><SectionTitle detail={String(children.length)}>{t("Subcategories")}</SectionTitle><Objects items={children} compact/></View>:null}
 <View style={{gap:8}}><SectionTitle detail={String(items.length)}>{t("Knowledge")}</SectionTitle><Pressable accessibilityRole="button" accessibilityLabel={recursive?t("Show direct assignments"):t("Include descendants")} onPress={()=>setRecursive(v=>!v)} style={{backgroundColor:c.fill,borderRadius:8,padding:10,minHeight:44,justifyContent:'center',alignSelf:'flex-start',maxWidth:'100%'}}><Text style={{color:c.fg,fontSize:12}}>{recursive?t("With descendants"):t("Direct only")}</Text></Pressable></View><Copy muted size={12}>{t("Active objects · ")}{recursive?t("includes subcategories"):t("direct assignments only")}</Copy><Objects items={items}/>{current(b,o)?<BodyList b={b} o={o} title={o.title}/>:null}</>;
}
function groupLabel(b:Brain,o:Obj,v:ViewSpec,key:string|null,t:(s:string)=>string){if(v.projection!==undefined&&list(o.data.projections??[]).find(p=>p.id===v.projection)?.group_by==='category'){if(key===null)return t('No recorded classification');const cat=b.taxonomy.categories.get(key);if(!cat)throw Error('Unavailable category');return cat.title+(cat.status==='active'?'':' · '+cat.status);}return key??t('Unclassified');}
// Keep overlapping groups bounded in the rendered tree, not in query semantics.
function GroupedItems({b,o,v,groups,total}:{b:Brain;o:Obj;v:ViewSpec;groups:[string|null,Obj[]][];total:number}){const {t}=useLanguage();
 const [page,setPage]=useState(0),size=4,count=Math.max(1,Math.ceil(groups.length/size)),at=Math.min(page,count-1);
 return <><Copy muted size={12}>{total}{t(" unique objects · ")}{groups.length}{t(" groups")}{v.projection!==undefined&&list(o.data.projections??[]).find(p=>p.id===v.projection)?.group_by==='category'?t(' · categories may overlap'):''}</Copy>{groups.slice(at*size,(at+1)*size).map(([key,group])=><View key={key===null?'none':'group:'+key} style={{gap:10}}><SectionTitle detail={String(group.length)}>{groupLabel(b,o,v,key,t)}</SectionTitle><Objects items={group}/></View>)}{count>1?<View style={{gap:8}}><Copy muted size={12}>{t("Groups")} {at*size+1}–{Math.min((at+1)*size,groups.length)} / {groups.length}</Copy><View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{at>0?<Action label={t("Previous groups")} onPress={()=>setPage(at-1)}/>:null}{at+1<count?<Action label={t("Next groups")} onPress={()=>setPage(at+1)}/>:null}</View></View>:null}{!groups.length?<Copy muted>{t("No matching objects.")}</Copy>:null}</>;
}
function Gallery({b,items}:{b:Brain;items:Obj[]}){
 const {t}=useLanguage();const [page,setPage]=useState(0),[selected,setSelected]=useState<string|null>(null);
 const {entries,limited}=useMemo(()=>galleryEntries(b,items),[b,items]);
 const pages=Math.max(1,Math.ceil(entries.length/20)),at=Math.min(page,pages-1);
 const visible=entries.slice(at*20,(at+1)*20),key=(e:GalleryEntry)=>JSON.stringify([e.object.id,e.file.path]);
 const active=visible.find(e=>key(e)===selected);
 if(!entries.length)return <><Copy muted>{t("No supported images in this view.")}</Copy><Objects items={items}/></>;
 return <><Copy muted size={12}>{t("Image previews")} · {entries.length}{limited?'+':''}</Copy>{limited?<Copy muted>{t("Gallery entry limit reached.")}</Copy>:null}{!canPreviewImage(b)?<Copy muted>{t("Image preview unavailable for this source.")}</Copy>:null}{visible.map(e=><View key={key(e)} style={{gap:6}}><ObjectLink o={e.object} compact/><Copy muted size={12}>{e.file.path}</Copy>{canPreviewImage(b)?<Action label={key(e)===selected?t("Hide image: ")+e.file.path:t("Preview image: ")+e.file.path} onPress={()=>setSelected(v=>v===key(e)?null:key(e))}/>:null}{active===e?<PngImage key={key(e)} b={b} o={e.object} c={e.file}/>:null}</View>)}{pages>1?<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{at>0?<Action label={t("Previous images")} onPress={()=>{setPage(at-1);setSelected(null);}}/>:null}{at+1<pages?<Action label={t("Next images")} onPress={()=>{setPage(at+1);setSelected(null);}}/>:null}<Copy muted size={12}>{at+1} / {pages}</Copy></View>:null}</>;
}
export function ViewPanel({b,o,index,projectionId}:{b:Brain;o:Obj;index:number;projectionId?:string}){const {t}=useLanguage();const l=useLabel();
 if(!current(b,o))return <Copy muted>{t('Derived collection is stale.')}</Copy>;
 if(b.taxonomy.missingFilters.has(o.id))return <Copy muted>{l('Unavailable category filter','絞り込みに使うカテゴリが見つかりません。')}</Copy>;
 const raw=projectionId?projectionView(o,projectionId):views(o)[index];
 const v=raw?expandView(o,raw):undefined;
 const resolved=projectionItems(b,o,v??{kind:'list'});
 const partial=resolved.missing||resolved.partialCategories;
 return <>
 {resolved.matched>resolved.items.length?<Copy muted>{l('View limited to the first '+resolved.items.length+' of '+resolved.matched+' items.',resolved.matched+'件のうち、先頭の'+resolved.items.length+'件を表示しています。')}</Copy>:null}
 {resolved.missing?<MissingItems count={resolved.missing}/>:null}
 {resolved.partialCategories?<Copy muted>{l('Category links are incomplete','カテゴリの参照切れがあります。')}</Copy>:null}
 {partial&&v&&['comparison','metric','rollup-chart','chart','table','map','route'].includes(v.kind)?<Copy muted>{l('This view requires complete collection data.','データが不足しているため集計できません。')}</Copy>
 :partial&&!resolved.items.length?<Copy muted>{l('No remaining items to display.','参照切れのため表示できる項目がありません。')}</Copy>
 :<CollectionContent b={b} o={o} v={v} index={index} resolved={resolved}/>}</>;
}
function CollectionContent({b,o,index,v,resolved}:{b:Brain;o:Obj;index:number;v?:ViewSpec;resolved:ReturnType<typeof projectionItems>}){
 const {t}=useLanguage(),{items}=resolved;
 if(!v)return <Objects items={items}/>;if(v.kind==='table')return <TablePages key={o.id+':'+index} b={b} o={o} v={v}/>;if(['comparison','chart','metric','rollup-chart','map','route'].includes(v.kind))return <DataView b={b} o={o} v={v} index={index}/>;if(v.kind==='bookshelf')return <Shelf b={b} items={items} groups={resolved.groups} v={v} o={o}/>;if(v.kind==='gallery')return <Gallery b={b} items={items}/>;if(v.kind==='timeline')return <Timeline b={b} items={items} v={v}/>;if(v.kind==='tree')return <Tree b={b} items={items}/>;if(v.kind==='summary'||v.kind==='list')return resolved.groups?<GroupedItems b={b} o={o} v={v} groups={resolved.groups} total={items.length}/>:<Objects items={items}/>;if(v.kind==='document')return <>{items.map(a=><Card key={a.id}><ObjectLink o={a}/>{current(b,a)?<BodyList b={b} o={a}/>:<Copy muted>{t("Stale derived content.")}</Copy>}</Card>)}</>;return <><Copy muted>{t("View")} “{v.kind}” {t("is not supported; showing its collection.")}</Copy><Objects items={items}/></>;}
function Collection({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const vs=views(o),[i,setI]=useState(()=>Math.max(0,vs.findIndex(v=>v.id===o.data.default_view)));return <><ScrollView horizontal contentContainerStyle={{gap:8}}>{vs.map((v,j)=><Action key={j} label={(i===j?'✓ ':'')+(typeof v.label==='string'?v.label:t(v.kind))} onPress={()=>setI(j)}/>)}</ScrollView><ViewBoundary key={i}><ViewPanel b={b} o={o} index={i}/></ViewBoundary></>;}
export function Page({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();return <>{list(o.data.sections).map(sec=><Card key={str(sec.id)}><SectionTitle>{str(sec.label)}</SectionTitle><ViewBoundary>{typeof sec.object==='string'?(()=>{const target=canonical(b,sec.object);return target&&!['collection','page'].includes(target.type)?<><ObjectLink o={target}/></>:<Copy muted>{t("Unavailable section.")}</Copy>;})():(()=>{const target=canonical(b,str(sec.collection));if(!target||target.type!=='collection')return <Copy muted>{t("Unavailable collection.")}</Copy>;const i=views(target).findIndex(v=>v.id===sec.view);return i<0?<Copy muted>{t("Unavailable view.")}</Copy>:<ViewPanel b={b} o={target} index={i}/>;})()}</ViewBoundary></Card>)}</>;}
function MetadataDetails({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const r=useLoad(b.source.key+':full:'+o.id,()=>fullObject(b,o));return <Card><Copy muted size={13}>{o.id} · {o.type} · revision {o.revision} · {o.status}</Copy>{r.error?<Copy muted>{t(r.error)}</Copy>:r.value?.raw.provenance!==undefined?<Copy size={13}>{JSON.stringify(r.value.raw.provenance,null,2)}</Copy>:!r.value?<Copy muted>{t("Loading metadata…")}</Copy>:null}</Card>;}
function FullDetail({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const [details,setDetails]=useState(false);const footer=<><MediaPanel b={b} o={o}/><PdfPanel b={b} o={o}/><CategoryLinks b={b} o={o}/><Related b={b} o={o}/><Action label={details?t("Hide details"):t("Details")} onPress={()=>setDetails(v=>!v)}/>{details?<MetadataDetails b={b} o={o}/>:null}</>;
 if(b.taxonomy.categories.has(o.id))return <><CategoryDetail b={b} o={o}/>{footer}</>;
 if(o.type==='work'&&current(b,o))return <>{o.status!=='active'?<Copy muted size={13}>{o.status}</Copy>:null}<Work b={b} o={o} footer={footer}/></>;
 return <><Heading>{o.title}</Heading>{typeof o.raw.updated_at==="string"&&o.content.length?<Copy muted size={12}>{o.raw.updated_at.slice(0,10)}</Copy>:null}{o.status!=='active'?<Copy muted size={13}>{o.status}</Copy>:null}{o.summary?<Copy>{o.summary}</Copy>:null}{o.tags.length?<Copy muted size={13}>{o.tags.join(' · ')}</Copy>:null}{!current(b,o)?<Card><Copy muted>{t("Derived data is stale; current content is not displayed.")}</Copy></Card>:o.type==='page'?<Page b={b} o={o}/>:o.type==='collection'?<Collection b={b} o={o}/>:o.type==='dataset'?<Dataset b={b} o={o}/>:<BodyList b={b} o={o} title={o.title}/>}{footer}</>;}


export function ObjectDetail({b,o}:{b:Brain;o:Obj}){const {t}=useLanguage();const r=useLoad(b.source.key+':detail:'+o.id,()=>o.type==='work'?fullObject(b,o):Promise.resolve(o));if(r.error)return <Copy muted>{t(r.error)}</Copy>;if(!r.value)return <Skeleton/>;return <FullDetail b={b} o={r.value}/>;}
