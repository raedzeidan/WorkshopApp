// Locate independently printed columns. Normalize vertical positions to the
// slope of the table header before matching rows or cropping any field.
const cx=w=>w.x+w.w/2, cy=w=>w.y+w.h/2;
const near=(a,b,width)=>Math.abs(cy(a)-cy(b))<width*.045;
const numberWord=w=>/^[1-9Il][0-9Oo]?[0Oo]{4}$/.test(w.text);
const qtyWord=w=>/^(?:qty\.?|ty\.?|uom|quantity)$/i.test(w.text);
const noWord=w=>/^(?:no\.?|item|pos\.?)$/i.test(w.text);
const rect=(left,top,right,bottom,width,height)=>({left:Math.max(0,left),top:Math.max(0,top),right:Math.min(width,right),bottom:Math.min(height,bottom)});
export function cardGeometry(words,width,height){
 let table=null;
 const headers=words.filter(w=>/^description[.:]?$/i.test(w.text));
 // If the print heading is unreadable, infer its column from No. and Qty.
 for(const no of words.filter(noWord)){
  const qty=words.find(w=>qtyWord(w)&&w.x-no.x>width*.24&&w.x-no.x<width*.52&&near(w,no,width));
  if(!qty||headers.some(w=>near(w,no,width)&&w.x>no.x&&w.x<qty.x))continue;
  const x=no.x+(qty.x-no.x)*.48;
  const first=words.filter(w=>w.x>x-width*.04&&w.x<x+width*.04&&cy(w)>cy(no)+width*.02&&cy(w)<cy(no)+width*.09&&/[\p{L}]{2,}/u.test(w.text)).sort((a,b)=>a.y-b.y)[0];
  if(first)headers.push({x:first.x,y:no.y+(qty.y-no.y)*.48,w:width*.07,h:no.h,text:'Description'});
 }
 for(const desc of headers.sort((a,b)=>b.y-a.y)){
  if(words.some(w=>/^model$/i.test(w.text)&&near(w,desc,width)&&w.x<desc.x&&desc.x-w.x<desc.w*1.4))continue;
  const no=words.filter(w=>noWord(w)&&near(w,desc,width)&&desc.x-w.x>width*.09&&desc.x-w.x<width*.42).sort((a,b)=>Math.abs(cy(a)-cy(desc))-Math.abs(cy(b)-cy(desc)))[0];
  if(!no)continue;
  const slope=(cy(desc)-cy(no))/(cx(desc)-cx(no));
  if(Math.abs(slope)>.16)continue;
  const y=w=>cy(w)-slope*(cx(w)-width/2);
  const qty=words.filter(w=>qtyWord(w)&&w.x>desc.x+width*.1&&Math.abs(y(w)-y(desc))<width*.02).sort((a,b)=>a.x-b.x)[0];
  const pay=words.filter(w=>/^(payment|payments|subtotal|[tf]erms[:.]?)$/i.test(w.text)&&w.x<desc.x-width*.06&&y(w)>y(desc)+width*.025).sort((a,b)=>y(a)-y(b))[0];
  const anchors=words.filter(w=>numberWord(w)&&Math.abs(w.x-no.x)<width*.065&&y(w)>y(desc)+width*.018&&(!pay||y(w)<y(pay))).sort((a,b)=>y(a)-y(b));
  if(!pay&&!anchors.length)continue;
  const top=y(desc)+Math.max(width*.018,Math.min(desc.h,no.h)*.6);
  const bottom=pay?y(pay)-Math.max(width*.013,pay.h*.7):Math.min(height,y(anchors.at(-1))+width*.022);
  if(bottom-top<width*.017||bottom-top>height*.45)continue;
  const num=rect(no.x-width*.018,top,no.x+width*.085,bottom,width,height);
  const description=rect(desc.x-width*.012,top,qty?Math.max(qty.x+Math.max(qty.w*.8,width*.027),desc.x+width*.19):desc.x+width*.42,bottom,width,height);
  table={slope,num,description,anchors,header:desc};break;
 }
 const slope=table?.slope??0,y=w=>cy(w)-slope*(cx(w)-width/2);
 const license=words.filter(w=>/^licen[cs]e$/i.test(w.text)).sort((a,b)=>b.confidence-a.confidence)[0];
 const vin=words.filter(w=>/^vin[:.]?$/i.test(w.text)&&(!license||w.x>license.x)&&(!license||Math.abs(y(w)-y(license))<width*.028))[0];
 const field=(label,rightLabel,nextPattern,maxWidth)=>{
  if(!label)return null;
  const next=words.filter(w=>nextPattern.test(w.text)&&Math.abs(w.x-label.x)<width*.065&&y(w)>y(label)+label.h*.7&&y(w)<y(label)+width*.09).sort((a,b)=>y(a)-y(b))[0];
  return rect(label.x-width*.009,y(label)+label.h*.49,rightLabel?Math.min(rightLabel.x-width*.01,label.x+width*maxWidth):label.x+width*maxWidth,next?y(next)-next.h*.57:y(label)+Math.max(label.h*2.3,width*.028),width,height);
 };
 const plate=field(license,vin,/^engine$/i,.13);
 const mileage=words.find(w=>/^initial$/i.test(w.text)&&vin&&w.x>vin.x&&Math.abs(y(w)-y(vin))<width*.028);
 const vinRect=field(vin,mileage,/^labor$/i,.24);
 return {table,plate,vin:vinRect,slope};
}
export function columnScope(numberText,descriptionText,clean){
 const numbers=String(numberText||'').split(/\n/).map(s=>s.replace(/\s/g,'')).filter(Boolean);
 const descriptions=String(descriptionText||'').split(/\n/).map(clean).filter(Boolean);
 if(!numbers.length||numbers.length!==descriptions.length||!numbers.every(s=>/^[1-9]\d?0000$/.test(s))||new Set(numbers).size!==numbers.length||!descriptions.every(s=>/[\p{L}]{2,}/u.test(s)))return null;
 // Preserve physical row order. Never union conflicting OCR item numbers.
 return descriptions;
}
export function plateFromCrop(text){
 const value=String(text||'').trim().replace(/[–—−]/g,'-').replace(/\s/g,'');
 return /^\d{1,3}-\d{3,7}$/.test(value)?value:'';
}
