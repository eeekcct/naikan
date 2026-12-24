// Fictional display fixture. Keep the compact protocol conformance fixture unchanged.
import {fixture,indexedFiles,fixtureSource} from './fixture';
import {utf8,type Source} from './model';
import {sha256} from './hash';
export function showcaseSource(engineering=false):Source {
 const files={...fixture},manifest=JSON.parse(files['brain.json']);
 const time='2026-06-01T09:00:00Z';
 function add(id:string,type:string,title:string,summary:string,data?:unknown,body?:string,day=1){
  const date='2026-06-'+String(day).padStart(2,'0')+'T09:00:00Z';
  const o={id,type,title,summary,revision:1,status:'active',created_at:time,updated_at:date,...(data?{data}:{}),...(body?{content:[{role:'primary',path:'body.md',media_type:'text/markdown'}]}:{})};
  manifest.objects.push(id);files['objects/'+id+'/object.json']=JSON.stringify(o);if(body)files['objects/'+id+'/body.md']=body;
 }
 files['objects/guide/body.md']+='\n\n[See field notes](brain:notes)\n\n| Item | Value |\n| --- | ---: |\n| Test table | 13 |\n';
 files['objects/chapter/body.md']='# The observatory\n\nThe sky was quiet when the lanterns came on.\n\nShe opened her notebook and began to draw. On the far side of the valley, the windows of the observatory shone like small squares of amber.\n\nFor a while she listened to the wind moving through the trees. There was no need to hurry. The notes she had gathered over the summer were waiting on the desk, arranged in careful stacks.\n\nWhen the first star appeared above the ridge, she turned to a fresh page and wrote down the date.\n\nSome things were worth remembering simply because they had happened.';
 const book=JSON.parse(files['objects/book/object.json']);book.data.shelf='Fiction';
 book.tags=['source-work:Night Atlas','lead:Mira'];
 const second='## Harbour　lights\n\nMira followed the trail of lanterns down to the harbour.\n';
 const third='The ferry was waiting under a pale moon.\n';
 const block=utf8(second+third),path='chapters/harbour.md';
 book.content=[{role:'chapter',path,media_type:'text/markdown',size:block.length,sha256:sha256(block)}];
 book.data.editions[0].chapters.push(
  {id:'two',title:'Harbour lights',path,offset:0,length:utf8(second).length},
  {id:'three',title:'Across the water',path,offset:utf8(second).length,length:utf8(third).length});
 delete files['objects/book/object.json'];
 files['works/book/object.json']=JSON.stringify(book);
 files['works/book/'+path]=second+third;
 manifest.object_roots={book:'works'};
 const stories=[
  ['quiet-sea','The quiet sea','Fiction','A small town at the edge of the ocean.'],
  ['winter-light','Winter light','Fiction','A journey through a quiet northern landscape.'],
  ['small-systems','Small systems','Essays','Notes on building useful, enduring systems.'],
  ['field-guide','Field guide to attention','Essays','A collection of reflections on observation.'],
  ['memory-atlas','An atlas of memory','Essays','An exploration of how ideas connect.']
 ];
 for(const [id,title,shelf,summary] of stories){
  const ch=id+'-chapter';add(ch,'record','Opening notes','The opening chapter.',undefined,'# Opening notes\n\n'+summary+'\n\nEvery collection begins with a small observation. Over time, these observations form a map of the things worth remembering.',1);
  add(id,'work',title,summary,{shelf,editions:[{id:'first',title:'First edition',chapters:[{id:'one',title:'Opening notes',object:ch}]}]},undefined,2);
 }
 const winter=JSON.parse(files['objects/winter-light/object.json']);
 winter.data.editions.push({id:'revised',title:'Revised edition',chapters:[
   {id:'one',title:'First snowfall',object:'winter-light-chapter'},
 ]});
 files['objects/winter-light/object.json']=JSON.stringify(winter);
 const quiet=JSON.parse(files['objects/quiet-sea/object.json']);
 quiet.data.editions[0].chapters[0].title='港町の朝';
 files['objects/quiet-sea/object.json']=JSON.stringify(quiet);
 files['objects/quiet-sea-chapter/body.md']=[
  '# 港町の朝',
  '港町に朝が来た。まだ誰も歩いていない坂道を下ると、遠くに小さな船が見えた。',
  '「今日は、よく晴れそうだね」',
  '店先で花に水をやっていた人が、海の向こうに目を細めた。潮の香りを運んでくる風が、少しずつ暖かくなってきた。',
  '防波堤の先に座り、古い手帳を開く。夏の終わりに書いた短い言葉の下に、今日の日付をそっと書き足した。'
 ].join('\n\n');
 const concepts=[
 ['storage','Storage architecture','Volumes, persistence and the boundary between data and compute.','Infrastructure'],
 ['database','Database internals','Pages, indexes and transaction isolation.','Database'],
 ['memory','Memory management','Address spaces, page tables and resource limits.','Linux'],
 ['networks','Network design','Routing, names and reliable communication.','Network'],
 ['query-plan','Query planning','Choosing an efficient strategy to retrieve data.','Database'],
 ['observability','Observability','Signals that help explain system behavior.','Infrastructure'],
 ['consistency','Consistency models','The guarantees offered by distributed storage.','Database'],
 ['processes','Process isolation','Understanding the boundaries of a running program.','Linux'],
 ['protocols','Protocol design','Stable contracts and independent implementations.','Architecture'],
 ['caching','Cache invalidation','Choosing when cached data can be reused.','Architecture']
 ];
 for(const [i,[id,title,summary,tag]] of concepts.entries()){
  add(id,'concept',title,summary,undefined,'# '+title+'\n\n'+summary+'\n\n## Principles\n\nSeparate identity from representation. Make boundaries explicit and record the assumptions behind each decision.\n\n## Related questions\n\n- What guarantees does the system provide?\n- What happens when a dependency changes?\n- How can we verify the result?',i<4?12-i:3);
  const o=JSON.parse(files['objects/'+id+'/object.json']);o.tags=[tag];
  if(['query-plan','consistency'].includes(id))o.relations=[{type:'part_of',target:'database'}];
  if(['observability','database'].includes(id))o.relations=[{type:'part_of',target:'storage'}];files['objects/'+id+'/object.json']=JSON.stringify(o);
 }
 for(const [id,title,summary] of [['project-garden','Knowledge garden','Organizing a fictional collection of notes.'],['project-lab','Systems lab','Small experiments in distributed systems.'],['project-reader','Reading room','A quiet space for long-form reading.']])add(id,'project',title,summary,undefined,'# '+title+'\n\n'+summary,2);
 manifest.required_features=['brain:publishing-v1','brain:taxonomy-v1','brain:object-roots-v1','brain:local-chapters-v1'];
 const categories=[['technology','Technology',[]],['operations','Operations',[]],['infrastructure-category','Infrastructure',['technology','operations']],['database-category','Database',['technology']],['linux-category','Linux',['technology']],['network-category','Network',['technology','operations']],['architecture-category','Architecture',['technology']]] as const;
 for(const [id,title,parents] of categories){add(id,'concept',title,'Synthetic category');const o=JSON.parse(files['objects/'+id+'/object.json']);o.profiles={'brain:taxonomy':{version:1,data:{kind:'category'}}};o.provenance={assertion:'statement',review:'unreviewed',sources:[{locator:'Synthetic showcase'}]};o.relations=parents.map(target=>({type:'part_of',target}));files['objects/'+id+'/object.json']=JSON.stringify(o);}
 for(const [id,,,tag] of concepts){const o=JSON.parse(files['objects/'+id+'/object.json']);o.classifications=[tag.toLowerCase()+'-category',...(id==='storage'?['database-category']:[])];files['objects/'+id+'/object.json']=JSON.stringify(o);}
 const learning=JSON.parse(files['objects/learning/object.json']);learning.data.query={type:['concept'],categories_any:['technology'],include_descendants:true,sort:{field:'updated_at',direction:'desc'}};learning.data.projections=[{id:'by-category',kind:'objects',group_by:'category',select:['title','classifications']}];learning.data.views.push({id:'chronology',kind:'timeline',date_field:'updated_at'},{id:'categories',kind:'list',label:'By category',projection:'by-category'});files['objects/learning/object.json']=JSON.stringify(learning);
 const dataset=JSON.parse(files['objects/measurements/object.json']);dataset.title='Sample activity log';dataset.data.columns[1].name='distance';
 const activity=JSON.parse(files['objects/activity/object.json']);activity.title='Activity records';activity.data.views.find((v:{id:string})=>v.id==='chart').y='distance';for(const p of activity.data.projections){if(p.field)p.field='distance';if(p.aggregate)p.aggregate.field='distance';}files['objects/activity/object.json']=JSON.stringify(activity);
 const extra=['name','duration_s','avg_heart_rate','elevation_gain_m','memo','laps','route'];
 dataset.data.columns.push(...extra.map((name,i)=>({name,type:i>0&&i<4?'number':'string',unit:[undefined,'s','bpm','m'][i]})));
 files['objects/measurements/object.json']=JSON.stringify(dataset);
 const cell=(v:unknown)=>'"'+JSON.stringify(v).replace(/"/g,'""')+'"';
 files['objects/measurements/data.csv']='time,distance,'+extra.join(',')+'\n'+[24,42,38,57,66,82].map((km,i)=>{
 const start=Date.UTC(2026,i,1),pace=310+i*3;
 const samples=Array.from({length:31},(_,j)=>{
 const a=j*Math.PI/15;
 return {time:new Date(start+Math.round(km*pace*j/30)*1000).toISOString(),latitude:40.76+.007*Math.cos(a)+.002*Math.sin(3*a)+i*.001,longitude:-73.97+(.009+i*.001)*Math.sin(a),distance_km:+(km*j/30).toFixed(2),pulse:135+j,pace:pace+Math.round(15*Math.sin(a)),elevation:40+Math.round(8*Math.cos(a))};
 });
 return [new Date(start).toISOString(),km,'Park loop',km*pace,i?150:'',16,'Fictional training log',cell([{distance_km:km/2,duration_s:km/2*pace},{distance_km:km/2,duration_s:km/2*pace}]),i?cell(samples):''].join(',')+'\n';
 }).join('');
 add('track','dataset','Route samples','Fictional route points.',{
  path:'data.csv',columns:[{name:'time',type:'datetime'},
   {name:'latitude',type:'number'},{name:'longitude',type:'number'},
   {name:'distance',type:'number',unit:'km'},{name:'elevation',type:'number',unit:'m'},
   {name:'pulse',type:'number',unit:'bpm'}]
 });
 const track=JSON.parse(files['objects/track/object.json']);
 track.content=[{role:'primary',path:'data.csv',media_type:'text/csv'}];
 files['objects/track/object.json']=JSON.stringify(track);
 files['objects/track/data.csv']='time,latitude,longitude,distance,elevation,pulse\n'+
  Array.from({length:31},(_,i)=>{
   const angle=i*Math.PI/15;
   const lat=40.76+0.007*Math.cos(angle)+0.002*Math.sin(3*angle);
   const lon=-73.97+0.012*Math.sin(angle);
   return [new Date(Date.UTC(2026,5,12,8,i)).toISOString(),lat,lon,i/5,Math.round(40+5*Math.cos(2*angle)),i===9?'':135+Math.round(i/2)].join(',');
  }).join('\n')+'\n';
 add('training','collection','Morning run','Route and measurements.',{
  query:{ids:['track']},views:[{id:'track',kind:'route',dataset:'track',latitude:'latitude',longitude:'longitude',order_by:'time'}]
 });
 manifest.entry_points.push({id:'running',label:'Morning run',target:'training',view:'track'});
 // Tiny RGB test swatches exercise the explicit single-image preview.
 add('palette','record','Field palette','Two colour samples.');
 const palette=JSON.parse(files['objects/palette/object.json']);
 const swatches:Record<string,number[]>={
 'pine.png':[137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 120, 156, 99, 48, 140, 240, 7, 0, 1, 150, 0, 217, 108, 212, 94, 148, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130],
 'sand.png':[137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 120, 156, 99, 56, 179, 161, 15, 0, 4, 86, 2, 11, 30, 138, 106, 59, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]
 };
 palette.content=Object.keys(swatches).map(path=>({role:'attachment',path,media_type:'image/png'}));
 files['objects/palette/object.json']=JSON.stringify(palette);
 add('samples','collection','Gallery','Colour studies.',{query:{ids:['palette']},views:[{kind:'gallery',id:'colours'}]});
 manifest.entry_points.push({id:'swatches',label:'Gallery',target:'samples',view:'colours'},{id:'samples',label:'Route data',target:'track'});
 if(engineering){
  manifest.required_features.push('brain:entity-graph-v1','brain:relation-types-v1','brain:edge-evidence-v1','brain:web-links-v1','brain:property-evidence-v1');
  for(const [id,kind] of [['recorder','product-model'],['field-unit','item']]){
    add(id,'concept','Field recorder',kind==='item'?'Field kit unit.':'Recorder model.');
    const key='objects/'+id+'/object.json',o=JSON.parse(files[key]);
    o.profiles={'brain:entity':{version:1,data:{kind}}};
    o.aliases=['Echo'];
    files[key]=JSON.stringify(o);
  }
  add('directory','collection','Entity directory','Find equipment and technologies.',{
    query:{ids:['recorder','field-unit','storage','database']},views:[{kind:'list',id:'list'}],
  });
  for(const id of ['storage','database','project-lab']){
    const key='objects/'+id+'/object.json',o=JSON.parse(files[key]);
    if(id==='project-lab')o.relations=[{type:'brain:uses',target:'database',evidence:{
      provenance:{assertion:'observation',review:'confirmed',sources:[{locator:'example:lab/dependencies'}]},confidence:'high',
    }}];
    else o.profiles={'brain:entity':{version:1,data:{kind:'technology'}}};
    if(id==='project-lab'){
      o.relations.push({type:'references',target:'palette'});
      o.profiles={...o.profiles,'brain:blueprint':{version:1,data:{
        intent:'Queue incoming samples while a worker is busy.',
        primary:'queued',
        resources:[['queued','Queued indicator','pine.png'],['processed','Processed indicator','sand.png']].map(([id,label,path])=>({
          id,label,role:'diagram',object:'palette',revision:1,path,sha256:sha256(new Uint8Array(swatches[path])),
        })),
        components:[
          {id:'queue',label:'Input queue',description:'Keep samples in arrival order.',resources:['queued']},
          {id:'worker',label:'Sample worker',description:'Process one sample at a time.',resources:['processed']},
        ],
        connections:[{id:'receive',from:'queue',to:'worker',label:'Send the oldest sample first'}],
        specifications:[
          {id:'capacity',component:'queue',label:'Capacity',basis:'adopted',value:120,unit:'samples'},
          {id:'latency',component:'worker',label:'Processing time',basis:'estimated',value:30,unit:'ms'},
        ],
      }}};
    }
    if(id==='database'){
      o.profiles['brain:web-links']={version:1,data:{links:[{rel:'documentation',url:'https://example.org/database'}]}};
      o.profiles['brain:properties']={version:1,data:{values:{'demo:page-size':{number:'8',unit:'KiB'}}}};
      o.profiles['brain:property-evidence']={version:1,data:{by_key:{'demo:page-size':{
        label:'Page size',condition:'Sample configuration',verified_at:time,
        provenance:{assertion:'statement',review:'unreviewed',sources:[{locator:'example:lab/config'}]},
      }}}};
    }
    files[key]=JSON.stringify(o);
  }
 }
 if(engineering){manifest.id='engineering-showcase';manifest.title='Engineering library';manifest.entry_points=[{id:'architecture',label:'Architecture',target:'learning',view:'list'},{id:'metrics',label:'Metrics',target:'activity',projection:'total-distance'},{id:'notes',label:'Notes',target:'guide'},{id:'directory',label:'Entity directory',target:'directory',view:'list'}];manifest.home=['learning','activity'];}
 else manifest.title='Sample library';
 files['brain.json']=JSON.stringify(manifest);const source=fixtureSource(indexedFiles(files),engineering?'engineering-showcase':'showcase',engineering?'engineering-showcase':'showcase');
 const prefix='objects/palette/';
 return {...source,paths:[...source.paths,...Object.keys(swatches).map(p=>prefix+p)],async readBytes(path){
  if(path.startsWith(prefix)&&Object.hasOwn(swatches,path.slice(prefix.length)))return new Uint8Array(swatches[path.slice(prefix.length)]);
  return source.readBytes!(path);
 }};
}
