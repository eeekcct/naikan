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
 files['objects/guide/body.md']+='\n\n| Item | Value |\n| --- | ---: |\n| Test table | 13 |\n';
 files['objects/chapter/body.md']='# The observatory\n\nThe sky was quiet when the lanterns came on.\n\nShe opened her notebook and began to draw. On the far side of the valley, the windows of the observatory shone like small squares of amber.\n\nFor a while she listened to the wind moving through the trees. There was no need to hurry. The notes she had gathered over the summer were waiting on the desk, arranged in careful stacks.\n\nWhen the first star appeared above the ridge, she turned to a fresh page and wrote down the date.\n\nSome things were worth remembering simply because they had happened.';
 const book=JSON.parse(files['objects/book/object.json']);book.data.shelf='Fiction';
 book.tags=['source-work:Night Atlas','lead:Mira'];
 const second='Mira followed the trail of lanterns down to the harbour.\n';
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
  const o=JSON.parse(files['objects/'+id+'/object.json']);o.tags=[tag];files['objects/'+id+'/object.json']=JSON.stringify(o);
 }
 for(const [id,title,summary] of [['project-garden','Knowledge garden','Organizing a fictional collection of notes.'],['project-lab','Systems lab','Small experiments in distributed systems.'],['project-reader','Reading room','A quiet space for long-form reading.']])add(id,'project',title,summary,undefined,'# '+title+'\n\n'+summary,2);
 manifest.required_features=['brain:taxonomy-v1','brain:object-roots-v1','brain:local-chapters-v1'];
 const categories=[['technology','Technology',[]],['operations','Operations',[]],['infrastructure-category','Infrastructure',['technology','operations']],['database-category','Database',['technology']],['linux-category','Linux',['technology']],['network-category','Network',['technology','operations']],['architecture-category','Architecture',['technology']]] as const;
 for(const [id,title,parents] of categories){add(id,'concept',title,'Synthetic category');const o=JSON.parse(files['objects/'+id+'/object.json']);o.profiles={'brain:taxonomy':{version:1,data:{kind:'category'}}};o.provenance={assertion:'statement',review:'unreviewed',sources:[{locator:'Synthetic showcase'}]};o.relations=parents.map(target=>({type:'part_of',target}));files['objects/'+id+'/object.json']=JSON.stringify(o);}
 for(const [id,,,tag] of concepts){const o=JSON.parse(files['objects/'+id+'/object.json']);o.classifications=[tag.toLowerCase()+'-category',...(id==='storage'?['database-category']:[])];files['objects/'+id+'/object.json']=JSON.stringify(o);}
 const learning=JSON.parse(files['objects/learning/object.json']);learning.data.query={type:['concept'],categories_any:['technology'],include_descendants:true,sort:{field:'updated_at',direction:'desc'}};learning.data.projections=[{id:'by-category',kind:'objects',group_by:'category',select:['title','classifications']}];learning.data.views.push({id:'categories',kind:'list',label:'By category',projection:'by-category'});files['objects/learning/object.json']=JSON.stringify(learning);
 const dataset=JSON.parse(files['objects/measurements/object.json']);dataset.title='Sample activity log';dataset.data.columns[1].name='distance';files['objects/measurements/object.json']=JSON.stringify(dataset);
 const activity=JSON.parse(files['objects/activity/object.json']);activity.title='Activity records';activity.data.views.find((v:{id:string})=>v.id==='chart').y='distance';for(const p of activity.data.projections){if(p.field)p.field='distance';if(p.aggregate)p.aggregate.field='distance';}files['objects/activity/object.json']=JSON.stringify(activity);
 files['objects/measurements/data.csv']='time,distance\n'+[24,42,38,57,66,82].map((v,i)=>'2026-'+String(i+1).padStart(2,'0')+'-01T00:00:00Z,'+v+'\n').join('');
 if(engineering){manifest.id='engineering-showcase';manifest.title='Engineering library';manifest.entry_points=[{id:'architecture',label:'Architecture',target:'learning',view:'list'},{id:'metrics',label:'Metrics',target:'activity',projection:'total-distance'},{id:'notes',label:'Notes',target:'guide'}];manifest.home=['learning','activity'];}
 else manifest.title='Sample library';
 files['brain.json']=JSON.stringify(manifest);return fixtureSource(indexedFiles(files),engineering?'engineering-showcase':'showcase',engineering?'engineering-showcase':'showcase');
}
