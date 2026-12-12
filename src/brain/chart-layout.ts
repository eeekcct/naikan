// Bounded chart geometry. Positive and negative values share a real zero baseline.
export type ChartItem={label:string;value:number|null};
export function chartLayout(items:ChartItem[]){
 const values=items.flatMap(a=>a.value!==null&&Number.isFinite(a.value)?[a.value]:[]);
 if(!values.length)return null;
 const lo=Math.min(0,...values),hi=Math.max(0,...values);
 // Scale before computing spans to avoid overflow on large finite values.
 const magnitude=Math.max(Math.abs(lo),Math.abs(hi));
 const order=magnitude?10**Math.floor(Math.log10(magnitude)):1;
 const scale=Number.isFinite(order)&&order>0?order:(magnitude||1);
 const min=lo/scale,max=hi/scale;
 const span=max-min||1;
 const rough=span/4,pow=10**Math.floor(Math.log10(rough)),q=rough/pow,step=(q<=1?1:q<=2?2:q<=2.5?2.5:q<=5?5:10)*pow;
 const floor=Math.floor(min/step)*step,ceil=Math.max(floor+step,Math.ceil(max/step)*step);
 const bound=Number.MAX_VALUE/scale,low=Math.max(-bound,floor),high=Math.min(bound,ceil);
 const first=Math.ceil(low/step-1e-10),last=Math.floor(high/step+1e-10);
 const ticks=Array.from({length:Math.max(0,last-first+1)},(_,i)=>{const v=(last-i)*step;return Math.abs(v)<step/1000?0:v;});
 const pos=(value:number)=>Math.max(0,Math.min(1,(high-value/scale)/(high-low)));
 const normalized=(v:number)=>Math.max(0,Math.min(1,(high-v)/(high-low)));
 return {zero:pos(0),ticks:ticks.map(v=>({position:normalized(v),label:formatNumber(v===0?0:Math.max(-Number.MAX_VALUE,Math.min(Number.MAX_VALUE,v*scale)))})),position:pos};
}
export function formatNumber(n:number){if(!Number.isFinite(n))return '—';if(n===0)return '0';if(Math.abs(n)>=1e6||Math.abs(n)<0.001)return n.toExponential(2);return new Intl.NumberFormat('en',{maximumSignificantDigits:4}).format(n);}

// Values are not axis ticks; preserve the full representable number instead of rounding to four significant digits.
export function exactNumber(n:number){return Number.isFinite(n)?String(n):'—';}
