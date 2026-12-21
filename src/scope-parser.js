// The job table has its own Description column, separate from Model Description.
const normalize=s=>String(s||'').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[–—−]/g,'-');
const clean=s=>normalize(s).trim().replace(/^['"‘’|]+\s*/,'').replace(/\s*[-|]+\s*$/,'').replace(/\s+/g,' ').trim();
const rowNo=s=>{const n=normalize(s).replace(/[Oo]/g,'0').replace(/[Il|]/g,'1').replace(/\s/g,'');return /^[1-9]\d?0000$/.test(n)?Number(n):null};
const footer=s=>/\b(?:payment\s*terms|payments\s*to|total\s*amount|recall\s*checked|sub\s*total)\b/i.test(s);
const descriptionHeader=s=>/\bdescription\b/i.test(s)&&! /\bmodel\s+description\b/i.test(s)&&/^\s*(?:(?:no\.?|item|pos\.?)\s+)?description(?:\s+(?:qty\.?|uom|unit|quantity|amount|price|no\.?))*\s*$/i.test(s.replace(/\s+/g,' ').trim());
export function scopeRowsFromText(text){
 const lines=normalize(text).split('\n').map(s=>s.trim()).filter(Boolean);
 const header=lines.findIndex(descriptionHeader);if(header<0)return new Map();
 const rows=new Map(),separate=[],unattached=[];let current=null;
 for(const line of lines.slice(header+1)){
  if(footer(line))break;
  // Only multiples of 10000 are item numbers. Accept OCR O/0 and stray scan marks.
  const m=line.match(/^(?:[^\w]*|[a-zA-Z]\s+|[1-9]\s+)([1-9Il][0-9Oo]{0,1}[0Oo]{4})(?:\s+|$)(.*)$/);
  if(m&&rowNo(m[1])){
   current=rowNo(m[1]);const desc=clean(m[2].replace(/\s{2,}(?:\d+(?:[.,]\d+)?\s*)+(?:pcs|ea|h|hr)?\s*$/i,'').replace(/\s+-\s+[\d=|]+$/,''));
   if(desc&&/[\p{L}]/u.test(desc))rows.set(current,desc);else separate.push(current);continue;
  }
  if(/^[\s|=-]+$/.test(line)||!/[\p{L}]/u.test(line))continue;
  const desc=clean(line);if(!desc||/^(?:qty\.?|uom|unit|no\.?)$/i.test(desc))continue;
  if(separate.length){unattached.push(desc);continue;}
  // Ignore unnumbered text; it may be footer or non-work information.
 }
 // Sparse OCR can emit the item-number column, then the description column.
 if(separate.length&&unattached.length===separate.length)separate.forEach((n,i)=>rows.set(n,unattached[i]));
 return rows;
}
export function wordsFromTsv(tsv){
 return String(tsv||'').split('\n').map(line=>line.split('\t')).filter(v=>v[0]==='5'&&v[11]?.trim()).map(v=>({x:+v[6],y:+v[7],w:+v[8],h:+v[9],confidence:+v[10],text:v.slice(11).join('\t').trim()})).filter(w=>Number.isFinite(w.x+w.y+w.w+w.h)&&w.w>0&&w.h>0);
}
const middle=w=>w.y+w.h/2;
const sameLine=(a,b)=>Math.abs(middle(a)-middle(b))<=Math.max(a.h,b.h)*.65;
export function locateScopeTable(words,width,height){
 for(const d of words.filter(w=>/^description[.:]?$/i.test(w.text)).sort((a,b)=>b.y-a.y)){
  const same=words.filter(w=>sameLine(w,d)&&w!==d);
  if(same.some(w=>/^model$/i.test(w.text)&&w.x<d.x&&d.x-w.x<d.w*1.6))continue;
  const number=same.filter(w=>/^(?:no\.?|item|pos\.?)$/i.test(w.text)&&w.x<d.x).sort((a,b)=>b.x-a.x)[0];
  const qty=same.find(w=>/^(?:qty\.?|uom|quantity)$/i.test(w.text)&&w.x>d.x);
  const anchors=words.filter(w=>rowNo(w.text)&&w.y>d.y+d.h*.6&&w.x<d.x&&(!number||Math.abs(w.x-number.x)<Math.max(number.w*3,width*.10))).sort((a,b)=>middle(a)-middle(b));
  if(!number&&!qty&&!anchors.length)continue;
  const pay=words.filter(w=>w.y>d.y+d.h&&/^(?:payment|payments|subtotal)$/i.test(w.text)).sort((a,b)=>a.y-b.y)[0];
  const bottom=pay?Math.max(d.y+d.h,pay.y-2):height;
  const active=anchors.filter(w=>middle(w)<bottom);
  if(!active.length&&!number&&!qty)continue;
  const left=Math.max(0,Math.floor((number?.x??active[0]?.x??d.x-width*.16)-width*.035));
  const right=Math.min(width,Math.ceil(Math.max(d.x+d.w*3.5,(qty?.x??d.x+width*.25)+width*.24)));
  return {header:d,number,qty,anchors:active,top:Math.max(0,Math.floor(d.y-d.h*.3)),left,right,bottom};
 }
 return null;
}
export function scopeRowsFromWords(words,width,height){
 const table=locateScopeTable(words,width,height);const rows=new Map();if(!table)return {rows,table};
 const {header,anchors,right,bottom}=table;
 const sorted=anchors.filter((w,i)=>i===0||rowNo(w.text)!==rowNo(anchors[i-1].text));
 // Assign words to the closest numbered row by vertical position; ignores columns
 // being split into separate OCR blocks. Text in the model section cannot enter.
 for(let i=0;i<sorted.length;i++){
  const anchor=sorted[i],n=rowNo(anchor.text),center=middle(anchor);
  const top=i? (middle(sorted[i-1])+center)/2:Math.max(header.y+header.h,center-Math.max(anchor.h*1.3,14));
  const end=i+1<sorted.length?(center+middle(sorted[i+1]))/2:Math.min(bottom,center+Math.max(anchor.h*1.25,14));
  const candidates=words.filter(w=>w.x>=header.x-header.w*.25&&w.x<right&&middle(w)>=top&&middle(w)<end&&w!==anchor).sort((a,b)=>a.x-b.x);
  const accepted=[];for(const w of candidates){const prev=accepted.at(-1);if(prev&&w.x-(prev.x+prev.w)>Math.max(header.w*.8,anchor.h*2.5))break;if(!prev&&w.x-header.x>header.w*.9)continue;if(prev&&/^\d+(?:[.,]\d+)?$/.test(w.text)&&w.x-prev.x-prev.w>anchor.h*.6)break;accepted.push(w);}
  const desc=clean(accepted.map(w=>w.text).join(' '));if(/[\p{L}]/u.test(desc))rows.set(n,desc);
 }
 return {rows,table};
}
export function combineScopeRows(...sources){
 const rows=new Map();for(const source of sources)for(const [n,text] of source||[])if(!rows.has(n)&&text)rows.set(n,text);
 return [...rows.entries()].sort((a,b)=>a[0]-b[0]).map(([,text])=>text);
}
