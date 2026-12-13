export type ParagraphLayout={index:number;y:number;height:number};
// Pick the paragraph intersecting the upper quarter of the viewport; when it
// is a gap, choose the closest visible paragraph. Never guess offscreen.
export function visibleParagraph(layouts:Iterable<ParagraphLayout>,top:number,height:number):number|undefined{
 if(!Number.isFinite(top)||!Number.isFinite(height)||height<=0)return;
 const point=top+height/4;let best:ParagraphLayout|undefined,distance=Infinity;
 for(const p of layouts){
  if(!Number.isInteger(p.index)||p.index<0||!Number.isFinite(p.y)||!Number.isFinite(p.height)||p.height<=0||p.y>=top+height||p.y+p.height<=top)continue;
  const d=point<p.y?p.y-point:point>p.y+p.height?point-(p.y+p.height):0;
  if(d<distance||d===distance&&(!best||p.y<best.y)){best=p;distance=d;}
 }
 return best?.index;
}
