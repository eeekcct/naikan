import {useMemo,useState} from 'react';
import {TextInput,View} from 'react-native';
import {useLibrary} from '../brain/session';
import {Copy,Heading,Screen,Objects,Action,useColors} from '../brain/ui';
import {SectionTitle} from '../brain/design';
export default function Categories(){
 const b=useLibrary().library?.brain;return b?<CategoryBrowser key={b.source.key} b={b}/>:<Screen><Copy muted>Brain unavailable.</Copy></Screen>;
}
function CategoryBrowser({b}:{b:import('../brain/model').Brain}){const c=useColors(),[q,setQ]=useState(''),[all,setAll]=useState(false),[unclassified,setUnclassified]=useState(false);
 const t=b.taxonomy,roots=[...t.categories.keys()].filter(id=>!t.parents.get(id)?.size),term=q.normalize('NFKC').toLowerCase().trim();
 const categories=t.ordered(all||term?t.categories.keys():roots).filter(o=>!term||[o.title,o.id,...o.aliases].join(' ').normalize('NFKC').toLowerCase().includes(term));
 const missing=useMemo(()=>[...b.objects.values()].filter(o=>o.status==='active'&&!t.categories.has(o.id)&&!t.assignments.get(o.id)?.size),[b,t]);
 return <Screen><Heading>Categories</Heading><Copy muted size={13}>Browse the classifications recorded in this Brain. An item may belong to multiple categories.</Copy><TextInput accessibilityLabel="Search categories" placeholder="Search categories" value={q} onChangeText={setQ} placeholderTextColor={c.muted} style={{color:c.fg,backgroundColor:c.fill,padding:12,borderRadius:10}}/><View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}><Action label={all?'Show roots':'Show all categories'} onPress={()=>setAll(v=>!v)}/><Action label={unclassified?'Hide unclassified':'No recorded classification'} onPress={()=>setUnclassified(v=>!v)}/></View><SectionTitle detail={String(categories.length)}>{term?'Search results':all?'All categories':'Root categories'}</SectionTitle><Objects items={categories} compact/>{unclassified?<><SectionTitle detail={String(missing.length)}>No recorded classification</SectionTitle><Copy muted size={12}>Active non-category objects; absence of an assignment does not establish absence of a relevant subject.</Copy><Objects items={missing}/></>:null}</Screen>;
}
