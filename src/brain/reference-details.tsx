import {useState} from 'react';
import {Text,View,Pressable} from 'react-native';
import * as Linking from 'expo-linking';
import {Pill,Sheet,useLabel,wrap} from './controls';
import {SectionTitle,useColors} from './design';
import {webLinks,webTarget,propertyProofs,type PropertyProof} from './linked-relations';
import {attributes} from './entity-graph';
import {canonical,current,type Brain,type Obj} from './model';
import {labels} from './subject-labels';
import {useOpenObject} from './tab-history-context';
import {localStamp} from './instant';

const titles:Record<string,[string,string]>={
  homepage:['Homepage','ホームページ'],specifications:['Specifications','仕様表'],manual:['Manual','取扱説明書'],
  documentation:['Documentation','ドキュメント'],repository:['Repository','リポジトリ'],
  support:['Support','サポート'],reference:['Reference','参考資料'],
};
const terms:Record<string,string>={confirmed:'確認済み',unreviewed:'未確認',disputed:'異議あり',
  observation:'観測',statement:'記述',inference:'推定',hypothesis:'仮説',opinion:'意見',mixed:'複合'};

function Destination({url,title}:{url:string;title:string}){
  const l=useLabel(),c=useColors(),dest=webTarget(url);
  const [visible,set]=useState(false),[failed,fail]=useState(false);
  if(!dest)return <Text selectable style={{color:c.muted}}>{url}</Text>;
  return <>
    <Pressable accessibilityRole="link" onPress={()=>{fail(false);set(true);}}
      style={{minHeight:44,justifyContent:'center',gap:3}}>
      <Text style={{color:c.fg,fontWeight:'600'}}>{title} ↗</Text>
      <Text numberOfLines={1} style={{color:c.muted,fontSize:13}}>{dest}</Text>
    </Pressable>
    {visible?<Sheet title={l('Open external link?','外部リンクを開きますか？')} close={()=>set(false)}>
      <Text selectable style={{color:c.fg}}>{dest}</Text>
      {dest.startsWith('http:')?<Text style={{color:c.fg}}>{l('Unencrypted HTTP','暗号化されていないHTTP通信です')}</Text>:null}
      {failed?<Text style={{color:c.fg}}>{l('Could not open link','リンクを開けませんでした')}</Text>:null}
      <View style={wrap}>
        <Pill title={l('Cancel','キャンセル')} press={()=>set(false)}/>
        <Pill active title={l('Open link','リンクを開く')} press={()=>{
          void Linking.openURL(dest).then(()=>set(false)).catch(()=>fail(true));
        }}/>
      </View>
    </Sheet>:null}
  </>;
}

function Evidence({b,proof,name}:{b:Brain;proof:PropertyProof;name:string}){
  const l=useLabel(),c=useColors(),open=useOpenObject(),[expanded,toggle]=useState(false);
  const p=proof.provenance,term=(key:string)=>l(key,terms[key]??key);
  return <>
    {proof.condition?<Text selectable style={{color:c.fg}}>{proof.condition}</Text>:null}
    <View style={wrap}>
      <Text style={{color:c.muted,fontSize:13,fontWeight:p.review==='disputed'?'700':'400'}}>
        {term(p.assertion)} · {term(p.review)}
      </Text>
      <Pill title={expanded?l('Hide sources','出典を閉じる'):l('Sources','出典')+' · '+p.sources.length}
        label={name+l(' sources','の出典')} press={()=>toggle(!expanded)}/>
    </View>
    {expanded?<View style={{gap:5}}>
      {proof.verified_at?<Text selectable style={{color:c.muted}}>{l('Checked ','照合日時 ')}{localStamp(proof.verified_at)}</Text>:null}
      {p.sources.map((source,n)=>{
        const id=typeof source.object==='string'?source.object:'',item=id?canonical(b,id):undefined;
        const url=String(source.locator??'');
        const usable=item&&current(b,item)&&(source.revision===undefined||(item.id===id&&source.revision===item.revision));
        return <View key={n} style={{gap:2}}>
          {item?<View style={wrap}>
            {usable?<Pill title={item.title} press={()=>open(item.id)}/>:<Text selectable style={{color:c.muted}}>{id} · {l('Source revision unavailable','出典の版を参照できません')}</Text>}
            {source.revision!==undefined?<Text style={{color:c.muted}}>rev. {String(source.revision)}</Text>:null}
          </View>:<Destination url={url} title={l('Source','参照元')}/>}
          {source.selector?<Text selectable style={{color:c.muted}}>{String(source.selector)}</Text>:null}
        </View>;
      })}
    </View>:null}
  </>;
}

export function ReferenceDetails({b,o}:{b:Brain;o:Obj}){
  const c=useColors(),l=useLabel();
  const links=webLinks(o),props=attributes(o),proofs=propertyProofs(o);
  if(!links.length&&!props.length)return null;
  return <View style={{gap:8}}>
    {props.length?<SectionTitle>{l('Properties','基本情報')}</SectionTitle>:null}
    {props.map(({key,value})=>{
      const proof=proofs[key],name=proof?.label??(Object.hasOwn(labels,key)?l(...labels[key]):key);
      return <View key={key} style={{gap:4}}>
        <View style={{...wrap,justifyContent:'space-between'}}>
          <Text selectable style={{color:c.muted}}>{name}</Text>
          <Text selectable style={{color:c.fg,fontWeight:'600'}}>{value}</Text>
        </View>
        {proof?<Evidence b={b} proof={proof} name={name}/>:null}
      </View>;
    })}
    {links.length?<SectionTitle>{l('Web links','参考リンク')}</SectionTitle>:null}
    {links.map(({rel,label,url,verified_at})=>{
      const purpose=Object.hasOwn(titles,rel)?l(...titles[rel]):rel;
      return <View key={rel+' '+url}>
        <Destination url={url} title={label&&label!==purpose?purpose+' · '+label:purpose}/>
        {verified_at?<Text style={{color:c.muted,fontSize:12}}>{l('Link checked ','リンク確認 ')}{localStamp(verified_at)}</Text>:null}
      </View>;
    })}
  </View>;
}
