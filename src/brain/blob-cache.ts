// Git object hashes are integrity/address checks, not security signatures.
import {utf8} from './model';
import {sha256} from './hash';
import {gitObjectFormat,isGitObjectId,type GitObjectFormat} from './git-object-id';
export function gitBlobId(bytes:Uint8Array,format:GitObjectFormat='sha1'){
 if(format==='sha256'){const prefix=utf8('blob '+bytes.length+'\0'),object=new Uint8Array(prefix.length+bytes.length);object.set(prefix);object.set(bytes,prefix.length);return sha256(object);}
 if(format!=='sha1')throw Error('Unsupported Git object format');
 const prefix=utf8('blob '+bytes.length+'\0'),len=prefix.length+bytes.length,padded=new Uint8Array(Math.ceil((len+9)/64)*64);padded.set(prefix);padded.set(bytes,prefix.length);padded[len]=128;const d=new DataView(padded.buffer);d.setUint32(padded.length-4,(len*8)>>>0);d.setUint32(padded.length-8,Math.floor(len/0x20000000));
 const h=[0x67452301,0xefcdab89,0x98badcfe,0x10325476,0xc3d2e1f0],w=new Uint32Array(80),rol=(v:number,n:number)=>(v<<n)|(v>>>(32-n));
 for(let p=0;p<padded.length;p+=64){for(let i=0;i<16;i++)w[i]=d.getUint32(p+i*4);for(let i=16;i<80;i++)w[i]=rol(w[i-3]^w[i-8]^w[i-14]^w[i-16],1);let [a,b,c,e,f]=h;for(let i=0;i<80;i++){const q=i<20?(b&c)|(~b&e):i<40?b^c^e:i<60?(b&c)|(b&e)|(c&e):b^c^e,k=i<20?0x5a827999:i<40?0x6ed9eba1:i<60?0x8f1bbcdc:0xca62c1d6;const x=(rol(a,5)+q+f+k+w[i])>>>0;f=e;e=c;c=rol(b,30);b=a;a=x;}[a,b,c,e,f].forEach((v,i)=>h[i]=(h[i]+v)>>>0);}
 return h.map(v=>v.toString(16).padStart(8,'0')).join('');
}
export function matchesGitBlob(bytes:Uint8Array,id:string,format?:GitObjectFormat){const actual=gitObjectFormat(id);return actual!==undefined&&(format===undefined||actual===format)&&gitBlobId(bytes,actual)===id;}
export class PublicBlobCache{
 private entries=new Map<string,Uint8Array>();private used=0;
 constructor(private readonly budget=8*1024*1024,private readonly maxEntries=1024){}
 private key(repo:string,sha:string){if(!/^repo-[1-9][0-9]*$/.test(repo)||!isGitObjectId(sha))throw Error('Invalid cache identity');return repo+':'+sha;}
 get(repo:string,sha:string,size:number){const key=this.key(repo,sha),bytes=this.entries.get(key);if(!bytes)return undefined;if(bytes.length!==size||!matchesGitBlob(bytes,sha)){this.entries.delete(key);this.used-=bytes.length;return undefined;}this.entries.delete(key);this.entries.set(key,bytes);return bytes.slice();}
 put(repo:string,sha:string,bytes:Uint8Array){const key=this.key(repo,sha);if(bytes.length>524288||!matchesGitBlob(bytes,sha))throw Error('Git blob integrity mismatch');if(bytes.length>this.budget||this.maxEntries<1)return;if(this.entries.has(key))return;while(this.entries.size&&(this.used+bytes.length>this.budget||this.entries.size>=this.maxEntries)){const first=this.entries.keys().next().value!;this.used-=this.entries.get(first)!.length;this.entries.delete(first);}this.entries.set(key,bytes.slice());this.used+=bytes.length;}
 clear(){this.entries.clear();this.used=0;}
}
export const publicBlobCache=new PublicBlobCache();
