// Shared authorization rule. The API enforces it independently of the UI.
export const appointmentEditors=Object.freeze(['admin','manager']);
export function canEditAppointments(role){return appointmentEditors.includes(role)}
export function ammanDay(offset=0,now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Amman',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 const date=new Date(Date.UTC(Number(values.year),Number(values.month)-1,Number(values.day)+offset));
 return date.toISOString().slice(0,10);
}
export function appointmentDate(day,now=new Date()){
 const today=ammanDay(0,now),tomorrow=ammanDay(1,now);
 if(day===undefined)return tomorrow; // legacy clients published tomorrow only
 return day===today||day===tomorrow?day:null;
}
export function validAppointmentCounts(counts,brands){
 return !!counts&&typeof counts==='object'&&!Array.isArray(counts)&&brands.every(k=>Number.isInteger(counts[k])&&counts[k]>=0&&counts[k]<=1000);
}
