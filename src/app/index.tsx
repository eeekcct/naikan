import { useState } from 'react';
import { TextInput,View } from 'react-native';
import { router } from 'expo-router';
import { useLibrary } from '../brain/session';
import { publicAvailable } from '../brain/public-source';
import { canonical,search,type Obj } from '../brain/model';
import { Action,Card,Copy,Heading,Objects,Screen,useColors } from '../brain/ui';
export default function Home(){const c=useColors(),s=useLibrary(),[q,setQ]=useState(''),[repo,setRepo]=useState('');const b=s.library?.brain;const home=b?b.home.map(id=>canonical(b,id)).filter((o):o is Obj=>!!o&&o.status==='active'):[];
 return <Screen><TextInput accessibilityLabel="Search knowledge" placeholder="Search knowledge" placeholderTextColor={c.muted} value={q} onChangeText={setQ} style={{backgroundColor:c.surface,color:c.fg,borderColor:c.line,borderWidth:1,borderRadius:12,padding:14,fontSize:17}}/>
 {s.busy?<><Copy muted>Loading library…</Copy><Action label="Cancel" onPress={s.cancel}/></>:null}{s.error?<Card><Copy>{s.error}</Copy></Card>:null}
 {s.library?<><Heading>{b?.title??s.library.source.label}</Heading><Copy muted size={13}>{s.library.source.key==='demo'?'Synthetic sample · no network':s.library.source.label+' · public, read-only snapshot'}</Copy>{b?<>{q?<Objects items={search(b,q)}/>:<><Card><Heading>Library</Heading><Objects items={home}/></Card><Card><Heading>Knowledge</Heading><Objects items={search(b,'').filter(o=>!home.some(h=>h.id===o.id))}/></Card></>}</>:<Copy muted>No brain.json — browse ordinary text files.</Copy>}<Action label="Browse files" onPress={()=>router.push('/explore')}/></>:null}
 <Card><Heading>Library source</Heading><Action label="Open sample library" onPress={s.demo}/>{publicAvailable?<><Copy muted>Public GitHub repositories only. No tokens or private data.</Copy><TextInput autoCapitalize="none" autoCorrect={false} accessibilityLabel="GitHub owner and repository" placeholder="owner/repository" placeholderTextColor={c.muted} value={repo} onChangeText={setRepo} style={{color:c.fg,borderWidth:1,borderColor:c.line,padding:12,borderRadius:8}}/><Action label="Open public repository" onPress={()=>s.connect(repo)}/></>:<Copy muted>The web preview is offline and uses sample data only.</Copy>}</Card>
 </Screen>;}
