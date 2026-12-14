import {useLabel} from '../brain/controls';
import {useLanguage} from '../brain/language';
import {useMemo,useState} from 'react';
import {TextInput,View} from 'react-native';
import {useLibrary} from '../brain/session';
import {Copy,Heading,Screen,Objects,Action,useColors} from '../brain/ui';
import {SectionTitle} from '../brain/design';
export default function Categories(){const {t}=useLanguage();
 const b=useLibrary().library?.brain;return b?<CategoryBrowser key={b.source.key} b={b}/>:<Screen><Copy muted>{t("Brain unavailable.")}</Copy></Screen>;
}
function CategoryBrowser({b}:{b:import('../brain/model').Brain}){const {t}=useLanguage();const l=useLabel(),c=useColors(),[q,setQ]=useState(''),[all,setAll]=useState(false),[unclassified,setUnclassified]=useState(false);
 const taxonomy=b.taxonomy,roots=[...taxonomy.categories.keys()].filter(id=>!taxonomy.parents.get(id)?.size),term=q.normalize('NFKC').toLowerCase().trim();
 const categories=taxonomy.ordered(all||term?taxonomy.categories.keys():roots).filter(o=>!term||[o.title,o.id,...o.aliases].join(' ').normalize('NFKC').toLowerCase().includes(term));
 const missing=useMemo(()=>[...b.objects.values()].filter(o=>o.status==='active'&&!taxonomy.categories.has(o.id)&&!taxonomy.missingAssignments.has(o.id)&&!taxonomy.assignments.get(o.id)?.size),[b,taxonomy]);
 return <Screen><Heading>{t("Categories")}</Heading><Copy muted size={13}>{t("Browse the classifications recorded in this Brain. An item may belong to multiple categories.")}</Copy>{taxonomy.incomplete?<Copy muted>{l('Some category links are missing. Counts may be incomplete.','一部のカテゴリが参照切れのため、件数に含まれない項目があります。')}</Copy>:null}<TextInput accessibilityLabel={t("Search categories")} placeholder={t("Search categories")} value={q} onChangeText={setQ} placeholderTextColor={c.muted} style={{color:c.fg,backgroundColor:c.fill,padding:12,borderRadius:10}}/><View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}><Action label={all?t("Show roots"):t("Show all categories")} onPress={()=>setAll(v=>!v)}/><Action label={unclassified?t("Hide unclassified"):t("No recorded classification")} onPress={()=>setUnclassified(v=>!v)}/></View><SectionTitle detail={String(categories.length)}>{term?t("Search results"):all?t("All categories"):t("Root categories")}</SectionTitle><Objects items={categories} compact/>{unclassified?<><SectionTitle detail={String(missing.length)}>{t("No recorded classification")}</SectionTitle><Copy muted size={12}>{t("Active non-category objects; absence of an assignment does not establish absence of a relevant subject.")}</Copy><Objects items={missing}/></>:null}</Screen>;
}
