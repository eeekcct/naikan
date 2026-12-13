import {useEffect,useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {Image} from 'expo-image';
import {requireOptionalNativeModule} from 'expo';
import {loadPdf,pdfBase64} from './pdf-preview';
import {useColors} from './design';
import {useLanguage} from './language';
import type {Brain,Obj,Content} from './model';
type Rendered={base64:string;width:number;height:number;count:number};
const native=requireOptionalNativeModule<{renderPage(data:string,page:number):Promise<Rendered>}>('NaikanPdf');
export const pdfPreviewEnabled=process.env.EXPO_PUBLIC_NAIKAN_PDF_PREVIEW==='1'&&native!==null;
export function PdfPreview({b,o,c}:{b:Brain;o:Obj;c:Content}){
 const {t}=useLanguage(),colors=useColors(),[page,setPage]=useState(0),[data,setData]=useState<{page:number;value:Rendered}>(),[error,setError]=useState(false);
 useEffect(()=>{let live=true;void loadPdf(b,o,c).then(bytes=>{if(!live||!native)throw Error('PDF preview unavailable.');return native.renderPage(pdfBase64(bytes),page);}).then(value=>{if(live&&!b.invalid)setData({page,value});},()=>{if(live)setError(true);});return()=>{live=false;};},[b,o,c,page]);
 const result=data?.page===page?data.value:undefined;
 if(error||b.invalid||!pdfPreviewEnabled)return <Text style={{color:colors.muted}}>{t('PDF preview unavailable.')}</Text>;
 return <View style={{gap:8}}>{result?<><Image source={{uri:'data:image/png;base64,'+result.base64}} cachePolicy="none" contentFit="contain" style={{width:'100%',aspectRatio:result.width/result.height,maxHeight:600}} accessibilityLabel={t('PDF page')+' '+(page+1)}/><Text style={{color:colors.muted}}>{page+1} / {result.count}</Text><View style={{flexDirection:'row',gap:8}}>{page>0?<Pressable accessibilityRole="button" onPress={()=>setPage(p=>p-1)} style={{padding:12,backgroundColor:colors.fill}}><Text style={{color:colors.fg}}>{t('Previous page')}</Text></Pressable>:null}{page+1<result.count?<Pressable accessibilityRole="button" onPress={()=>setPage(p=>p+1)} style={{padding:12,backgroundColor:colors.fill}}><Text style={{color:colors.fg}}>{t('Next page')}</Text></Pressable>:null}</View></>:<Text style={{color:colors.muted}}>{t('Loading…')}</Text>}</View>;
}
