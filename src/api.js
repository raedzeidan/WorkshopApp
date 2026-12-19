export {parseOrder,mergeOrder} from './order-parser.js';
const BASE=(import.meta.env?.VITE_API_URL||'https://br-square-dew-bh44d66f-workshopapi.compute.c-10.eu-central-1.aws.neon.tech').replace(/\/$/,'');
const SESSION_KEY='workshop-session';
export function getSession(){try{const old=sessionStorage.getItem(SESSION_KEY);const token=localStorage.getItem(SESSION_KEY)||old;if(old&&token===old){localStorage.setItem(SESSION_KEY,old);sessionStorage.removeItem(SESSION_KEY)}return token}catch{return sessionStorage.getItem(SESSION_KEY)}}
export function saveSession(token){try{localStorage.setItem(SESSION_KEY,token);sessionStorage.removeItem(SESSION_KEY)}catch{sessionStorage.setItem(SESSION_KEY,token)}}
export function clearSession(){try{localStorage.removeItem(SESSION_KEY)}catch{}try{sessionStorage.removeItem(SESSION_KEY)}catch{}}
export async function api(path,method='GET',body){const token=getSession();const res=await fetch(BASE+path,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const data=await res.json().catch(()=>({error:'SERVER_ERROR'}));if(!res.ok){if(res.status===401&&path!=='/login'){clearSession();window.dispatchEvent(new Event('workshop-logout'))}throw new Error(data.error||'SERVER_ERROR')}return data}
export const brands=['Audi','Volkswagen','Skoda','Other'];
export const roles=['admin','advisor','manager','leader','supervisor','technician','support','quality','washing'];
export const categories=['electrical','mechanical','tires','recall','maintenance'];
export const eventTypes=['received','handover','assigned','start','task_done','task_reopened','finding','support','support_accepted','finish','quality','return','rework','release','washed','deliver','waiting_changed','appointments_published','archived'];
export const colors={Audi:'#111111',Volkswagen:'#0076C7',Skoda:'#78FAAE',Other:'#71777B'};
export function localDay(offset=0){let d=new Date();d.setDate(d.getDate()+offset);return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Amman',year:'numeric',month:'2-digit',day:'2-digit'}).format(d)}
