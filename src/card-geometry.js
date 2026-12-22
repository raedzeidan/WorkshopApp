// Locate independently printed columns. Normalize vertical positions to the
// slope of the table header before matching rows or cropping any field.
const cx=w=>w.x+w.w/2, cy=w=>w.y+w.h/2;
const near=(a,b,width)=>Math.abs(cy(a)-cy(b))<width*.068;
const numberWord=w=>/^[1-9Il][0-9Oo]?[0Oo]{4}$/.test(w.text);
const qtyWord=w=>/^(?:qty\.?|ty\.?|iy\.?|uom|quantity)$/i.test(w.text);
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
 const slope=table?.slope??0;
 const tableY=w=>cy(w)-slope*(cx(w)-width/2);
 const license=words.filter(w=>/^licen[cs]e$/i.test(w.text)).sort((a,b)=>b.confidence-a.confidence)[0];
 const vin=words.filter(w=>/^vin[:.]?$/i.test(w.text)&&(!license||w.x>license.x)&&(!license||Math.abs(tableY(w)-tableY(license))<width*.04))[0];
 const localSlope=license&&vin&&cx(vin)-cx(license)>width*.07?(cy(vin)-cy(license))/(cx(vin)-cx(license)):slope;
 const fieldSlope=Math.abs(localSlope)<.2&&Math.abs(localSlope-slope)<.09?localSlope:slope;
 const y=w=>cy(w)-fieldSlope*(cx(w)-width/2);
 // Layout fallback for badly recognized table headings. Use the known form's
 // vehicle labels and a printed number/header, rather than guessing from text.
 if(!table&&license&&vin){
  const minY=y(license)+width*.065,maxY=y(license)+width*.36;
  const no=words.filter(w=>noWord(w)&&w.x>license.x&&w.x<vin.x&&y(w)>minY&&y(w)<maxY).sort((a,b)=>y(a)-y(b))[0];
  const d=words.filter(w=>/^description[.:]?$/i.test(w.text)&&w.x>vin.x&&y(w)>minY&&y(w)<maxY).sort((a,b)=>y(a)-y(b))[0];
  const anchor=words.filter(w=>numberWord(w)&&w.x>license.x&&w.x<vin.x&&y(w)>minY&&y(w)<maxY).sort((a,b)=>y(a)-y(b))[0];
  if((no||d)&& (anchor||no&&d)){
   const nx=no?.x??anchor?.x??d.x-width*.18;
   const dx=d?.x??vin.x+(vin.x-license.x)*.72;
   const headerY=no?y(no):y(d);
   const qty=words.filter(w=>qtyWord(w)&&w.x>dx+width*.12&&Math.abs(y(w)-headerY)<width*.025).sort((a,b)=>a.x-b.x)[0];
   const top=headerY+width*.017;
   const pay=words.filter(w=>/^(payment|payments|subtotal|[tf]erms[:.]?)$/i.test(w.text)&&w.x<dx&&y(w)>top).sort((a,b)=>y(a)-y(b))[0];
   const right=qty?Math.max(qty.x+width*.033,dx+width*.22):dx+width*.29;
   let bottom=pay?y(pay)-width*.014:0;
   if(!bottom){
    // Follow successive printed lines, stop at a large vertical gap. This
    // excludes handwritten notes below the job table.
    const spots=words.filter(w=>w.x>=dx-width*.03&&w.x<right&&y(w)>top&&y(w)<top+height*.25&&/[\p{L}]{2,}/u.test(w.text)).map(y).sort((a,b)=>a-b);
    let last=anchor?y(anchor):top,found=false;
    for(const p of spots){if(p<last-width*.018)continue;if(p-last>width*.038)break;last=Math.max(last,p);found=true}
    if(found||anchor)bottom=last+width*.019;
   }
   if(bottom>top+width*.014&&bottom-top<height*.4){
    const anchors=words.filter(w=>numberWord(w)&&Math.abs(w.x-nx)<width*.075&&y(w)>top&&y(w)<bottom);
    table={slope:fieldSlope,num:rect(nx-width*.024,top,nx+width*.095,bottom,width,height),description:rect(dx-width*.035,top,right,bottom,width,height),anchors,header:d??{x:dx,y:headerY,w:width*.07,h:license.h,text:'Description'}};
   }
  }
 }

 const field=(label,rightLabel,nextPattern,maxWidth)=>{
  if(!label)return null;
  const next=words.filter(w=>nextPattern.test(w.text)&&Math.abs(w.x-label.x)<width*.065&&y(w)>y(label)+label.h*.7&&y(w)<y(label)+width*.09).sort((a,b)=>y(a)-y(b))[0];
  return rect(label.x-width*.009,y(label)+label.h*.49,rightLabel?Math.min(rightLabel.x-width*.01,label.x+width*maxWidth):label.x+width*maxWidth,next?y(next)-next.h*.57:y(label)+Math.max(label.h*2.3,width*.028),width,height);
 };
 let plate=field(license,vin,/^engine$/i,.13);
 if(plate){
  const printed=words.filter(w=>/^\d{1,3}[-–]\d{3,7}$/.test(w.text)&&w.x>=plate.left-width*.01&&w.x<plate.right&&y(w)>plate.top-width*.008&&y(w)<plate.bottom+width*.008).sort((a,b)=>a.x-b.x)[0];
  if(printed)plate=rect(printed.x-width*.008,y(printed)-printed.h*.8,printed.x+printed.w+width*.008,y(printed)+printed.h*.8,width,height);
 }
 const mileage=words.find(w=>/^initial$/i.test(w.text)&&vin&&w.x>vin.x&&Math.abs(y(w)-y(vin))<width*.028);
 const vinRect=field(vin,mileage,/^labor$/i,.24);
 const modelLabel=words.filter(w=>/^model$/i.test(w.text)&&words.some(d=>/^description$/i.test(d.text)&&d.x>w.x&&d.x-w.x<width*.14&&Math.abs(y(d)-y(w))<width*.018)).sort((a,b)=>b.confidence-a.confidence)[0];
 const mileageHeader=modelLabel&&words.filter(w=>/^mileage$/i.test(w.text)&&w.x>modelLabel.x&&Math.abs(y(w)-y(modelLabel))<width*.03).sort((a,b)=>a.x-b.x)[0];
 const model=field(modelLabel,mileageHeader,/^vin$/i,.32);
 return {table,plate,vin:vinRect,model,slope:table?.slope??slope,fieldSlope};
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
