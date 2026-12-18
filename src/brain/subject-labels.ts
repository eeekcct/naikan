import {profile,ENTITY,EVENT} from './graph-profiles';
import type {Obj} from './model';

export const labels:Record<string,[string,string]>={
  system:['System','システム'],tool:['Tool','ツール'],language:['Language','言語'],software:['Software','ソフトウェア'],
  configuration:['Configuration','構成記録'],'life:purchase-report':['Purchase report','購入申告の原記録'],
  'life:delivery':['Delivery','受け取り'],'life:choice':['Choice','選択'],
  'hardware:ram':['RAM','メモリ'],technology:['Technology','技術'],service:['Service','サービス'],character:['Character','登場人物'],
  'media-title':['Media title','作品名'],book:['Book','蔵書'],project:['Project','プロジェクト'],
  concept:['Concept','概念'],work:['Work','作品'],record:['Record','記録'],preference:['Preference','好み'],
  'life:request':['Request','申請'],'data:import':['Import','取り込み'],
  'life:reservation':['Reservation','予約'],'life:selection':['Choice','選択'],
  'tech:migration':['Migration','移行'],'tech:deployment':['Deployment','導入'],
  'life:cancellation':['Cancellation','取消'],'tech:update':['Update','更新'],
  item:['Item','個体'], 'product-model':['Product model','製品型'],organization:['Organization','組織'],
  person:['Person','人物'],place:['Place','場所'],purchase:['Purchase','購入'],sale:['Sale','売却'],
  transfer:['Transfer','譲渡'],run:['Run','ランニング'],use:['Use','使用'],failure:['Failure','故障'],
  'brain:price':['Total price','取引総額'],'brain:distance':['Distance','距離'],
  'brain:actor':['Actor','行為者'],'brain:instrument':['Equipment','使用したもの'],
  'brain:item':['Item','対象'],'brain:from':['From','譲渡元'],'brain:to':['To','取得者'],
  'brain:place':['Place','場所'],'brain:manufacturer':['Manufacturer','メーカー'],
  'brain:instance-of':['Model','製品型'],'brain:candidate':['Candidate','比較候補'],
  part_of:['Part of','所属'],dataset:['Dataset','データセット'],collection:['Collection','一覧'],page:['Page','ページ'],
  references:['Reference','参照'],depends_on:['Depends on','依存先'],related_to:['Related','関連'],
};

export function subject(o:Obj){
 const kind=profile(o.raw,ENTITY)?.kind??profile(o.raw,EVENT)?.kind;
 return typeof kind==='string'?kind:o.type;
}
export function names(key:string){
 return Object.hasOwn(labels,key)?labels[key]:undefined;
}
