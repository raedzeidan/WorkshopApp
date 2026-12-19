// Parse both inline fields and the multi-column printed service-order layout.
// Only use a numeric order guess when it is next to the printed Order No label.
const norm=s=>String(s||'').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/\r/g,'').replace(/[–—−]/g,'-');
const compact=s=>s.trim().replace(/\s+/g,' ');
const vinRe=/\b[A-HJ-NPR-Z0-9]{17}\b/i;
const makeRe=/\b(Audi|Volkswagen|Volk[s5]wagen|VW|Skoda|Škoda|Other)\b/i;
const parseMake=v=>{if(!v)return '';if(/^audi$/i.test(v))return 'Audi';if(/^(vw|volk)/i.test(v))return 'Volkswagen';if(/koda/i.test(v))return 'Skoda';return 'Other'};
const cleanModel=v=>compact(v).replace(/^['"‘’]+|['"‘’]+$/g,'').replace(/^(?:Audi|Volkswagen|VW|Škoda|Skoda)\s+/i,'').replace(/^(Q[2-8]|A[1-8]|S[1-8])(?=\d\.\d|\d{2}\b)/i,'$1 ').replace(/^(Q[2-8]|A[1-8]|S[1-8])\s*(\d)(\d)\b/i,'$1 $2.$3');
export function parseOrder(raw){
 const text=norm(raw),lines=text.split('\n').map(compact).filter(Boolean);
 const find=(re)=>text.match(re)?.[1]?.trim()||'';
 const so=text.match(/\bS[O0]\s*[-:]?\s*(\d(?:\s*\d){5})(?!\d)/i)?.[1]||find(/(?:service\s*order|order\s*(?:no\.?|number))\s*[:.]?\s*\n?\s*(?:[S$5][O0]|[O0])?\s*(\d(?:\s*\d){5})(?!\d)/i);
 const result={order_number:so?'SO'+so.replace(/\s/g,''):'',vin:(text.match(vinRe)?.[0]||'').toUpperCase(),make:'',model:'',license:'',mileage:'',scope:[]};
 const header=lines.findIndex(l=>/\bmake\b.*model.*mileage/i.test(l));
 if(header>=0){
  const row=lines.slice(header+1,header+4).find(l=>makeRe.test(l)&&/\d/.test(l));
  if(row){const match=row.match(makeRe);result.make=parseMake(match[1]);const rest=row.slice(match.index+match[0].length).trim();
   const numericRest=rest.replace(/([§$])(?=\d[,.]\d{3}\b)/g,'5');
   const mileage=numericRest.match(/(?:^|\s)(\d{1,3}(?:[,. ]\d{3})+|\d{4,7})(?=\s|$)/);
   if(mileage){result.mileage=mileage[1].replace(/\D/g,'');result.model=cleanModel(rest.slice(0,mileage.index));}
  }
 }
 if(!result.make){const value=find(/(?:^|\n)\s*make\s*[:=]?\s*(?:\n\s*)?(Audi|Volkswagen|VW|Skoda|Škoda|Other)\b/i);result.make=parseMake(value);}
 if(!result.make&&result.vin){const wmi=result.vin.slice(0,3);if(/^(WAU|WUA|WAC|TRU)/.test(wmi))result.make='Audi';else if(/^(WVW|WV1|WV2|3VW|1VW|WVG)/.test(wmi))result.make='Volkswagen';else if(/^(TMB|TMP)/.test(wmi))result.make='Skoda';}
 if(!result.model)result.model=cleanModel(find(/(?:^|\n)\s*model(?: description)?\s*[:=]?\s*(?:\n\s*)?([^\n]+?)(?=\s+(?:mileage|service advisor)|\n|$)/i).replace(/^(?:Mileage|Service Advisor).*$/i,''));
 if(!result.mileage)result.mileage=find(/(?:^|\n)\s*(?:mileage|odometer|kilomet(?:er|re)s?)\s*(?:\(km\))?\s*[:=]?\s*(?:\n\s*)?([\d,. ]{1,12})(?=\s|$)/i).replace(/\D/g,'');
 // Plate and VIN are printed side by side, underneath their headers.
 const plateHeader=lines.findIndex(l=>/licen[cs]e|registration number|plate number/i.test(l)&&/\bVIN\b/i.test(l));
 if(plateHeader>=0){const row=lines.slice(plateHeader+1,plateHeader+4).find(l=>vinRe.test(l));if(row){const vin=row.match(vinRe);const before=row.slice(0,vin.index);result.license=before.match(/\b\d{1,3}\s*-\s*\d{3,7}\b/)?.[0]?.replace(/\s/g,'')||before.match(/\b[A-Z0-9]{1,4}\s+[0-9]{3,7}\b/i)?.[0]||'';}}
 if(!result.license){const plate=find(/(?:^|\n)\s*(?:licen[cs]e|registration|plate)(?:\s*(?:number|no\.?))?\s*[:=]?\s*(?:\n\s*)?(\d{1,3}\s*-\s*\d{3,7}|[A-Z0-9]{1,4}\s+[0-9]{3,7})\b/i);result.license=plate.replace(/\s*-\s*/g,'-');}
 const start=lines.findIndex(l=>/(?:^|\s)(?:no\.?|item)\s+description/i.test(l)||/description\s+qty/i.test(l));
 const end=lines.findIndex((l,i)=>i>start&&/payment\s*terms|payments\s*to|total\s*amount|recall checked/i.test(l));
 const work=lines.slice(start>=0?start+1:0,end>=0?end:undefined);
 const tasks=new Map();
 for(const l of work){const m=l.match(/(?:^|\s)(\d{4,6})\s+([A-Za-z].*)/);if(m){let desc=m[2].replace(/\s*[-|]+\s*$/,'').replace(/\s+-\s+[\d=|]+$/,'').trim();if(desc&&!/^(?:engine|customer|payment)\s+(?:no|terms)/i.test(desc))tasks.set(m[1],desc);}}
 result.scope=[...tasks.values()];
 return result;
}
export function mergeOrder(primary,secondary){
 const out={...primary};for(const k of ['order_number','vin','make','model','license','mileage'])if(!out[k]&&secondary[k])out[k]=secondary[k];
 if(secondary.scope.length>out.scope.length)out.scope=secondary.scope;
 return out;
}
