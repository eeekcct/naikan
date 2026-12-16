import {Text,View,Pressable,useColorScheme,type ViewStyle} from 'react-native';
import {SymbolView} from 'expo-symbols';
import type {ReactNode} from 'react';

export function useColors(){const dark=useColorScheme()==='dark';return dark?{dark,bg:'#191a1a',surface:'#202222',fg:'#f0f0ed',muted:'#a9adaa',accent:'#e6e9e3',line:'#353837',fill:'#292c2b',quiet:'#202322',onAccent:'#191a1a'}:{dark,bg:'#fcfcfb',surface:'#ffffff',fg:'#202321',muted:'#646a65',accent:'#242b26',line:'#e5e7e3',fill:'#eff1ee',quiet:'#f6f7f4',onAccent:'#ffffff'};}
const symbols={
 copy:{ios:'doc.on.doc',android:'content_copy',web:'content_copy'},
 zoomIn:{ios:'plus',android:'add',web:'add'},
 zoomOut:{ios:'minus',android:'remove',web:'remove'},
 fit:{ios:'viewfinder',android:'center_focus_strong',web:'center_focus_strong'},
 mapLeft:{ios:'chevron.left',android:'keyboard_arrow_left',web:'keyboard_arrow_left'},
 mapRight:{ios:'chevron.right',android:'keyboard_arrow_right',web:'keyboard_arrow_right'},
 mapUp:{ios:'chevron.up',android:'keyboard_arrow_up',web:'keyboard_arrow_up'},
 mapDown:{ios:'chevron.down',android:'keyboard_arrow_down',web:'keyboard_arrow_down'},
 back:{ios:'arrow.left',android:'arrow_back',web:'arrow_back'},
 bookmark:{ios:'bookmark',android:'bookmark_border',web:'bookmark_border'},
 filter:{ios:'slider.horizontal.3',android:'tune',web:'tune'},
 rows:{ios:'list.bullet',android:'view_list',web:'view_list'},
 broken:{ios:'exclamationmark.triangle',android:'link_off',web:'link_off'},
 lock:{ios:'lock',android:'lock',web:'lock'},
 home:{ios:'house',android:'home',web:'home'},more:{ios:'ellipsis',android:'more_horiz',web:'more_horiz'},book:{ios:'books.vertical',android:'library_books',web:'library_books'},folder:{ios:'folder',android:'folder',web:'folder'},chart:{ios:'chart.bar',android:'bar_chart',web:'bar_chart'},document:{ios:'doc.text',android:'description',web:'description'},search:{ios:'magnifyingglass',android:'search',web:'search'},chevron:{ios:'chevron.right',android:'chevron_right',web:'chevron_right'},down:{ios:'chevron.down',android:'expand_more',web:'expand_more'},close:{ios:'xmark',android:'close',web:'close'},settings:{ios:'gearshape',android:'settings',web:'settings'},grid:{ios:'square.grid.2x2',android:'grid_view',web:'grid_view'},refresh:{ios:'arrow.clockwise',android:'refresh',web:'refresh'},check:{ios:'checkmark',android:'check',web:'check'},layers:{ios:'square.stack',android:'layers',web:'layers'}
} as const;
export type GlyphName=keyof typeof symbols;
export function Glyph({name,color,size=22}:{name:GlyphName;color:string;size?:number}){return <SymbolView name={symbols[name]} size={size} tintColor={color} fallback={<Text style={{color,fontSize:size*.6}}>·</Text>}/>;}
export function SectionTitle({children,detail}:{children:ReactNode;detail?:string}){const c=useColors();return <View style={{flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',gap:12,marginTop:4}}><Text accessibilityRole="header" style={{fontSize:17,fontWeight:'600',color:c.fg,flex:1}}>{children}</Text>{detail?<Text style={{fontSize:12,color:c.muted}}>{detail}</Text>:null}</View>;}
export function QuietRow({label,accessibilityLabel,detail,icon,onPress,style}:{label:string;accessibilityLabel?:string;detail?:string;icon?:GlyphName;onPress:()=>void;style?:ViewStyle}){const c=useColors();return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel??label} onPress={onPress} style={({pressed})=>[{flexDirection:'row',alignItems:'center',gap:12,minHeight:52,paddingVertical:10,borderBottomWidth:1,borderColor:c.line,backgroundColor:pressed?c.fill:c.bg},style]}>{icon&&icon!=='chevron'?<Glyph name={icon} color={c.muted} size={20}/>:null}<View style={{flex:1,gap:3}}><Text style={{color:c.fg,fontSize:15,fontWeight:'500'}}>{label}</Text>{detail?<Text style={{color:c.muted,fontSize:12}}>{detail}</Text>:null}</View><Glyph name="chevron" color={c.muted} size={15}/></Pressable>;}
