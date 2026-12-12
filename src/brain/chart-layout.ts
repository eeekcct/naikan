// Bounded chart geometry. Positive and negative values share a real zero baseline.
export type ChartItem={label:string;value:number|null};
export function chartLayout(items:ChartItem[]){
 const values=items.flatMap(a=>a.value!==null&&Number.isFinite(a.value)?[a.value]:[]);
 if(!values.length)return null;
 const lo=Math.min(0,...values),hi=Math.max(0,...values);
 // Scale before computing spans to avoid overflow on large finite values.
 const scale=Math.max(Math.abs(lo),Math.abs(hi))||1;
 const min=lo/scale,max=hi/scale;
 const span=max-min||1;
 const rough=span/4,pow=10**Math.floor(Math.log10(rough)),q=rough/pow,step=(q<=1?1:q<=2?2:q<=2.5?2.5:q<=5?5:10)*pow;
 const low=Math.floor(min/step)*step,high=Math.max(low+step,Math.ceil(max/step)*step);
 const ticks=Array.from({length:Math.round((high-low)/step)+1},(_,i)=>{const v=high-i*step;return Math.abs(v)<step/1000?0:v;});
 const pos=(value:number)=>Math.max(0,Math.min(1,(high-value/scale)/(high-low)));
 const normalized=(v:number)=>(high-v)/(high-low);
 return {zero:pos(0),ticks:ticks.map(v=>({position:normalized(v),label:formatNumber(v*scale)})),position:pos};
}
export function formatNumber(n:number){if(!Number.isFinite(n))return '—';if(n===0)return '0';if(Math.abs(n)>=1e6||Math.abs(n)<0.001)return n.toExponential(2);return new Intl.NumberFormat('en',{maximumSignificantDigits:4}).format(n);}

// Values are not axis ticks; preserve the full representable number instead of rounding to four significant digits.
export function exactNumber(n:number){return Number.isFinite(n)?String(n):'—';}
