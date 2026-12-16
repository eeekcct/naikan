// Date.parse alone drops fractional digits after milliseconds. Keep fractional
// seconds separate while the platform resolves the timezone and whole second.
export function instant(value:string) {
  const match=/^(.{19})(?:\.([0-9]+))?([zZ]|[+-]\d\d:\d\d)$/.exec(value);
  const seconds=Date.parse(match ? match[1]+match[3].toUpperCase() : value);
  return {seconds,fraction:match?.[2]?.replace(/0+$/,'')??''};
}
export function compareInstants(a:string,b:string) {
  const x=instant(a), y=instant(b);
  if (!Number.isFinite(x.seconds)||!Number.isFinite(y.seconds)) return NaN;
  return x.seconds-y.seconds || (x.fraction===y.fraction?0:x.fraction<y.fraction?-1:1);
}

// Date-only observations have no time zone. Instants use the device's calendar.
export function localDay(value:string){
  if(!value||/^\d{4}-\d\d-\d\d$/.test(value))return value;
  const d=new Date(instant(value).seconds);
  if(!Number.isFinite(d.getTime()))return '';
  return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),
    String(d.getDate()).padStart(2,'0')].join('-');
}
export function deviceZone(){return Intl.DateTimeFormat().resolvedOptions().timeZone;}
export function localStamp(value:string){
  const date=localDay(value);
  if(!date||date===value)return value;
  const d=new Date(instant(value).seconds);
  return date+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':')+' '+deviceZone();
}
