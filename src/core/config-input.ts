// Decode without relying on a platform TextDecoder supporting fatal mode.
export function decodeUtf8(bytes: Uint8Array): string | undefined {
  const chunks: string[] = [];
  let units: number[] = [];
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length) {
    const first = bytes[i++];
    let code = first;
    if (first >= 0x80) {
      const count = first < 0xc2 ? 0 : first < 0xe0 ? 1 : first < 0xf0 ? 2 : first < 0xf5 ? 3 : 0;
      if (!count || i + count > bytes.length) return undefined;
      code = first & (0x7f >> (count + 1));
      for (let j = 0; j < count; j++) {
        const next = bytes[i++];
        if ((next & 0xc0) !== 0x80) return undefined;
        code = (code << 6) | (next & 0x3f);
      }
      if (code < [0, 0x80, 0x800, 0x10000][count] || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return undefined;
    }
    if (code < 0x10000) units.push(code);
    else {
      code -= 0x10000;
      units.push(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
    }
    if (units.length >= 4096) {
      chunks.push(String.fromCharCode(...units));
      units = [];
    }
  }
  chunks.push(String.fromCharCode(...units));
  return chunks.join('');
}

// Iterative grammar scan: no JSON object exists until its escaped keys have been checked.
// The reader never rewrites a bundle. Refuse metadata when JS would
// silently change a numeric value, including an underflow to zero.
function decimal(token: string) {
  const [base, exponent='0'] = token.toLowerCase().split('e');
  const [whole, fraction=''] = base.replace('-', '').split('.');
  const digits=(whole+fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant=digits.replace(/0+$/, '');
  return (base.startsWith('-')?'-':'')+significant+'e'+(Number(exponent)-fraction.length+digits.length-significant.length);
}

export function scanJson(source: string): 'json' | 'duplicate-key' | undefined {
  type Frame = { keys?: Set<string>; close?: string; state: 'first-key' | 'first-value' | 'key' | 'colon' | 'value' | 'after' };
  const frames: Frame[] = [{ state: 'value' }];
  const tokenizer = /[ \t\n\r]*("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|[{}\[\],:])/y;
  let offset = 0;
  let duplicate = false;
  for (let found = tokenizer.exec(source); found; found = tokenizer.exec(source)) {
    offset = tokenizer.lastIndex;
    const token = found[1];
    if (/^[-0-9]/.test(token)) {
      const n=Number(token);
      if (!Number.isFinite(n) || (Number.isInteger(n)&&!Number.isSafeInteger(n)) ||
          decimal(token)!==decimal(String(n))) return 'json';
    }
    const frame = frames[frames.length - 1];
    switch (frame.state) {
      case 'after':
        if (token === frame.close) frames.pop();
        else if (frame.close && token === ',') frame.state = frame.keys ? 'key' : 'value';
        else return 'json';
        break;
      case 'first-key':
      case 'key': {
        if (frame.state === 'first-key' && token === '}') { frames.pop(); break; }
        if (token[0] !== '"') return 'json';
        const key = JSON.parse(token) as string;
        if (frame.keys!.has(key)) duplicate = true;
        frame.keys!.add(key);
        frame.state = 'colon';
        break;
      }
      case 'colon':
        if (token !== ':') return 'json';
        frame.state = 'value';
        break;
      default:
        if (frame.state === 'first-value' && token === ']') { frames.pop(); break; }
        frame.state = 'after';
        if (token === '{') frames.push({ keys: new Set(), close: '}', state: 'first-key' });
        else if (token === '[') frames.push({ close: ']', state: 'first-value' });
        else if (token === ':' || token === ',' || token === ']' || token === '}') return 'json';
    }
  }
  if (frames.length !== 1 || frames[0].state !== 'after' || /[^ \t\n\r]/.test(source.slice(offset))) return 'json';
  return duplicate ? 'duplicate-key' : undefined;
}
