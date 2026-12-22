import {ammanDay} from './appointment-policy.js';
// A cutoff means strictly before 00:00 on the selected day in Amman.
export function cleanupSelection(input,now=new Date()){
 if(!input||typeof input!=='object')return null;
 if(input.mode==='all'&&!input.before)return {mode:'all',before:null};
 const d=input.before;
 if(input.mode!=='before'||typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<'2000-01-01'||d>ammanDay(0,now))return null;
 const parsed=new Date(d+'T00:00:00Z');
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==d)return null;
 return {mode:'before',before:d};
}
