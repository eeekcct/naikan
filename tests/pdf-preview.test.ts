import {expect,test} from 'bun:test';
import {validatePdf,pdfBase64} from '../src/brain/pdf-preview';
import {utf8} from '../src/brain/model';
test('bounded PDF header and end marker checks',()=>{const bytes=utf8('%PDF-1.7\nexample\n%%EOF\n');expect(validatePdf(bytes)).toBe(bytes);expect(pdfBase64(utf8('abc'))).toBe('YWJj');for(const bad of [utf8('not a PDF'),utf8('%PDF-1.7\nmissing end'),new Uint8Array(524289)])expect(()=>validatePdf(bad)).toThrow();});
