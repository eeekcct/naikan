// Git object IDs identify the repository's object format. Brain Protocol
// SHA-256 content digests are a separate format and must not use this helper.
export type GitObjectFormat='sha1'|'sha256';
export function gitObjectFormat(value:unknown):GitObjectFormat|undefined{
 if(typeof value!=='string'||(value.length!==40&&value.length!==64)||/[^0-9a-f]/.test(value))return undefined;
 return value.length===40?'sha1':'sha256';
}
export function isGitObjectId(value:unknown,format?:GitObjectFormat):value is string{
 const actual=gitObjectFormat(value);return actual!==undefined&&(format===undefined||actual===format);
}
