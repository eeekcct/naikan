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
