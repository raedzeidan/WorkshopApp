import {prepareAttachment} from './media.js';
import {canAddAdditionalWork} from './review-policy.js';
import {canOverrideStages,workflowStages,stageIndex,stageSelection} from './stage-policy.js';
import {canEditAppointments,validAppointmentCounts} from './appointment-policy.js';
import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Home,BriefcaseBusiness,CalendarDays,UserRound,Bell,CarFront,Camera,Plus,Search,ArrowLeft,ArrowRight,Clock,Check,Mic,Image,LogOut,Globe,RefreshCw,ChevronDown,AlertCircle,Trash2,ClipboardList,Headphones,Settings} from 'lucide-react';
import {en,ar,roleLabel,statusLabel,eventLabel} from './i18n.js';
import {api,brands,roles,eventTypes,colors,localDay,parseOrder,mergeOrder,getSession,saveSession,clearSession} from './api.js';
import './style.css';
import {InstallApp,OfflineBanner,registerPwa,PushSettings,syncPush} from './pwa.jsx';
import {scanJobCard,warmScanner} from './scan.js';
const initialLang=localStorage.getItem('workshop-language')||'en';
const dateFmt=(d,lang)=>d?new Intl.DateTimeFormat(lang==='ar'?'ar-JO':'en-GB',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Amman',numberingSystem:'latn'}).format(new Date(d)):'—';
const emptyForm={order_number:'',mileage:'',make:'Audi',model:'',license:'',vin:'',waiting:false,scope:['']};
const isOne=(u,...r)=>r.includes(u?.role);
function VehicleStatus({v,t,stat,allowAdditional=true}){
 return <div className="vehicle-status-stack"><div className={'status '+v.status}><Clock size={14}/>{stat(v.status)}{v.waiting&&<span className="waiting-badge">{t('waiting')}</span>}</div>{allowAdditional&&v.additional_work_count>0&&<div className="status additional-work"><ClipboardList size={14}/>{t('additionalWork')} · {v.additional_work_count}</div>}</div>
}
function Accordion({title,sub,children, className=''}) {
 const [open,O]=useState(false);
 return <section className={'accordion '+className}><button type="button" className="accordion-header" aria-expanded={open} onClick={()=>O(x=>!x)}><span className="accordion-title"><b>{title}</b>{sub&&<small>{sub}</small>}</span><ChevronDown className={open?'rotated':''} size={20}/></button>{open&&<div className="accordion-body">{children}</div>}</section>
}
function AttachmentPreview({a,t,onOpen,endpoint="/attachments/"}){
 const [file,F]=useState(null),[failed,E]=useState(false);
 useEffect(()=>{let active=true;api(endpoint+a.id).then(x=>{if(active)F(x)}).catch(()=>{if(active)E(true)});return()=>{active=false}},[a.id,endpoint]);
 return <div className="attachment-preview">{file?(file.mime.startsWith('image/')?<button type="button" className="attachment-image" onClick={()=>onOpen(file)} aria-label={a.filename}><img src={file.data} alt={a.filename} loading="lazy"/></button>:<audio controls preload="metadata" src={file.data}/>):<button className="btn secondary" onClick={()=>onOpen(null,a.id)}><Image size={16}/>{failed?a.filename:t('loading')}</button>}<small>{a.filename}</small></div>
}
function App(){
 const [lang,L]=useState(initialLang),[user,U]=useState(null),[check,C]=useState(true),[page,P]=useState('home'),[jobs,J]=useState([]),[selected,S]=useState(null),[detail,D]=useState(null),[notifs,N]=useState([]),[error,E]=useState(''),[busy,B]=useState(false),[filter,F]=useState('all'),[search,Q]=useState(''),[notice,M]=useState('');
 const dashboardVersion=useRef(0),detailVersion=useRef(0),dashboardPending=useRef(null);
 const t=k=>(lang==='ar'?ar:en)[k]||en[k]||k; const role=k=>t(roleLabel[k]||k);const stat=k=>t(statusLabel[k]||k);const ev=k=>t(eventLabel[k]||k);
 const notify=key=>{M(t(key));setTimeout(()=>M(''),3000)};
 useEffect(()=>{localStorage.setItem('workshop-language',lang);document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr'},[lang]);
 useEffect(()=>{const logout=()=>{dashboardVersion.current++;detailVersion.current++;dashboardPending.current=null;U(null);P('home');S(null);D(null);J([]);N([])};window.addEventListener('workshop-logout',logout);if(getSession())api('/me').then(U).catch(e=>{if(getSession())E(e instanceof TypeError?'offline':e.message)}).finally(()=>C(false));else C(false);return()=>window.removeEventListener('workshop-logout',logout)},[]);
 useEffect(()=>{if(user?.id)syncPush(api,lang)},[user?.id,lang]);
 useEffect(()=>{if(!user)return;const open=()=>{detailVersion.current++;P('notifications');S(null);D(null)};const handler=e=>{if(e.data?.type==='workshop-open-notifications')open()};navigator.serviceWorker?.addEventListener('message',handler);if(new URLSearchParams(location.search).get('notifications')==='1'){open();history.replaceState(null,'',location.pathname)}return()=>navigator.serviceWorker?.removeEventListener('message',handler)},[user?.id]);
 // A single dashboard request, independent of page navigation. Pause polling
 // in the background and reject out-of-order responses (including after cleanup).
 const refresh=async(force=true)=>{
  if(!user)return;
  const token=getSession();
  if(!force&&dashboardPending.current)return dashboardPending.current;
  const version=++dashboardVersion.current;
  const pending=api('/dashboard').then(({vehicles,notifications})=>{
   if(getSession()===token&&dashboardVersion.current===version){J(vehicles);N(notifications)}
  }).catch(e=>{if(getSession()===token&&dashboardVersion.current===version)E(e.message)});
  dashboardPending.current=pending;
  try{await pending}finally{if(dashboardPending.current===pending)dashboardPending.current=null}
 };
 useEffect(()=>{
  if(!user)return;
  const poll=()=>{if(!document.hidden)refresh(false)};
  refresh();const timer=setInterval(poll,15000);document.addEventListener('visibilitychange',poll);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',poll);dashboardVersion.current++;dashboardPending.current=null};
 },[user?.id]);
 const loadDetail=async(id,{quiet=false}={})=>{
  const token=getSession(),version=++detailVersion.current;
  try{const data=await api('/vehicles/'+id);if(getSession()===token&&detailVersion.current===version)D(data)}
  catch(e){if(getSession()===token&&detailVersion.current===version){
   if(e.message==='NOT_FOUND'||e.message==='FORBIDDEN'){P('jobs');S(null);D(null);refresh();if(!quiet)E(e.message)}
   else if(!quiet){E(e.message);P('jobs');S(null);D(null)}
  }}
 };
 useEffect(()=>{
  if(!user||!selected||page!=='detail')return;
  let pending=false;
  const poll=async()=>{if(!document.hidden&&!pending){pending=true;try{await loadDetail(selected,{quiet:true})}finally{pending=false}}};
  const timer=setInterval(poll,15000);
  return()=>clearInterval(timer);
 },[user?.id,selected,page]);
 const run=async(fn)=>{B(true);E('');try{return await fn()}catch(e){E(e instanceof TypeError?'offline':e.message);return null}finally{B(false)}};
 useEffect(()=>{document.querySelector('.content')?.scrollTo(0,0)},[page,selected]);
 const go=p=>{detailVersion.current++;E('');P(p);if(p!=='detail'){S(null);D(null)}};
 const show=async id=>{E('');S(id);P('detail');D(null);await loadDetail(id)};
 const sync=async()=>{await Promise.all([refresh(),selected?loadDetail(selected):Promise.resolve()])};
 const action=async(a,extra={})=>run(async()=>{await api('/vehicles/'+selected+'/action','POST',{action:a,...extra});if(a==='archive')go('home');else await sync();if(a==='archive')await refresh();return true});
 const sign=async(e)=>{e.preventDefault();let b=Object.fromEntries(new FormData(e.target));await run(async()=>{const d=await api('/login','POST',b);saveSession(d.token);U(d.user);P('home')})};
 const primary=colors[user?.brand]||colors.Audi;
 const btn=(name,onClick,kind='primary',Icon)=> <button className={'btn '+kind} disabled={busy} onClick={onClick}>{Icon&&<Icon size={18}/>} {t(name)}</button>;
 const back=()=>go(user?.role==='admin'&&page==='detail'?'jobs':'home');
 const head=(title,sub)=> <><div className="section-head"><h1>{t(title)}</h1>{page!=='home'&&page!=='jobs'&&<button className="icon-button" onClick={back} aria-label={t('back')}>{lang==='ar'?<ArrowRight/>:<ArrowLeft/>}</button>}</div>{sub&&<p className="muted">{sub}</p>}</>;
 const card=v=><button className="vehicle-card" key={v.id} onClick={()=>show(v.id)}><div className="vehicle-top"><span className="car-icon" style={{background:colors[v.make]||colors.Other,color:v.make==='Skoda'?'#111':'white'}}><CarFront/></span><div className="identity"><span>{v.make} {v.model}</span><strong dir="ltr">{v.license}</strong><small dir="ltr">{v.order_number}</small></div><span className="chevron">{lang==='ar'?'‹':'›'}</span></div><VehicleStatus v={v} t={t} stat={stat} allowAdditional={user.role!=='quality'}/>{v.total_tasks>0&&<div className="progress"><span style={{width:(v.done_tasks/v.total_tasks*100)+'%'}}/></div>}</button>;
 if(check)return <div className="initial">{t('loading')}</div>;
 if(!user)return <main className="login" style={{'--primary':'#111111','--on-primary':'#fff'}}><div className="login-top"><div><CarFront size={25}/> <b>WorkshopApp</b></div><button className="language" onClick={()=>L(lang==='en'?'ar':'en')}><Globe size={16}/>{lang==='en'?'العربية':'English'}</button></div><OfflineBanner lang={lang}/><div className="login-content"><div className="login-emblem"><CarFront size={40}/></div><h1>{t('workshop')}</h1><p className="muted">{t('loginHelp')}</p><form onSubmit={sign}><label>{t('employee_no')}<input name="employee_no" autoComplete="username" placeholder="1024" required maxLength={32}/></label><label>{t('pin')}<input type="password" inputMode="numeric" name="pin" autoComplete="current-password" minLength="4" maxLength="12" pattern="[0-9]{4,12}" required placeholder="••••"/></label>{error&&<div role="alert" className="error"><AlertCircle size={18}/>{t(error)}</div>}<button className="btn primary" disabled={busy}>{busy?t('loading'):t('signin')}</button></form><InstallApp lang={lang}/></div></main>;
 const allVisible=jobs.filter(v=>filter==='all'||(filter==='additional-work'?v.additional_work_count>0:v.status===filter)).filter(v=>[v.make,v.model,v.order_number,v.license,v.vin].join(' ').toLowerCase().includes(search.toLowerCase()));
 const counts={new:jobs.filter(v=>v.status==='received').length,in_progress:jobs.filter(v=>['assigned','in_progress','quality','workshop'].includes(v.status)).length,ready:jobs.filter(v=>v.status==='ready').length,delivered:jobs.filter(v=>v.status==='delivered').length};
 return <div className="app" style={{'--primary':primary,'--on-primary':user.brand==='Skoda'?'#111111':'#fff'}}><header className="header"><div><b className="brand-title">{user.brand==='Skoda'?'Škoda':user.brand} | {t('workshop')}</b><small>{user.name} · {role(user.role)}</small></div><div className="header-actions"><button className="icon-button" onClick={()=>go('notifications')} aria-label={t('notifications')}><Bell size={21}/>{notifs.some(n=>!n.read_at)&&<i/>}</button></div></header><main className="content"><OfflineBanner lang={lang}/>
 {error&&<div className="error" role="alert"><AlertCircle size={18}/><span>{t(error)}</span><button onClick={()=>E('')}>×</button></div>}{notice&&<div className="success">{notice}</div>}
 {(page==='home'||page==='jobs')&&(user.role==='admin'&&page==='home'?<Admin t={t} role={role} run={run} notify={notify} user={user} updateUser={U} busy={busy} refresh={refresh}/>:<>{head(user.role==='admin'?'allVehicles':isOne(user,'manager','supervisor')?'overview':user.role==='advisor'?'myVehicles':user.role==='technician'?'assignedJobs':user.role==='support'?'openSupport':'queue')}<div className="overview-panel"><div className="overview-label"><CarFront size={18}/><b>{t('today')} · {jobs.length} {t('vehicleCount')}</b></div><div className="metrics">{Object.entries(counts).map(([k,v])=><div key={k}><strong>{v}</strong><small>{t(({in_progress:'inProgress',new:'newVehicleStatus',ready:'readyCount',delivered:'deliveredCount'})[k])}</small></div>)}</div></div>{isOne(user,'advisor','manager')&&btn('addVehicle' ,()=>go('intake'),'primary',Camera)}<div className="search"><Search size={18}/><input value={search} onChange={e=>Q(e.target.value)} placeholder={t('search')}/><button className="bare" aria-label={t('reload')} onClick={refresh}><RefreshCw size={17}/></button></div><div className="filter"><select value={filter} onChange={e=>F(e.target.value)}>{['all','received','workshop','assigned','in_progress','quality','washing','ready','delivered',...(user.role!=='quality'?['additional-work']:[])].map(s=><option key={s} value={s}>{s==='all'?t('all'):s==='additional-work'?t('additionalWork'):stat(s)}</option>)}</select><small>{t('sort')}</small></div><div className="cards">{allVisible.length?allVisible.map(card):<div className="empty"><CarFront size={36}/><p>{t('empty')}</p></div>}</div></>)}
 {page==='intake'&&<Intake t={t} run={run} setError={E} onSave={async b=>{await run(async()=>{const v=await api('/vehicles','POST',b);await Promise.all([refresh(),show(v.id)])})}}/>}
 {page==='detail'&&(!detail?<div className="empty">{t('loading')}</div>:user.role==='admin'?<AdminVehicle detail={detail} t={t} stat={stat} ev={ev} lang={lang} run={run} sync={sync} busy={busy} back={back} notify={notify}/>:<Job detail={detail} user={user} t={t} stat={stat} ev={ev} lang={lang} run={run} action={action} sync={sync} setError={E} busy={busy} back={back} notify={notify}/>)}

 {page==='appointments'&&<Appointments t={t} lang={lang} user={user} run={run} notify={notify}/>}
 {page==='notifications'&&<>{head('notifications')}{btn('markRead',()=>run(async()=>{await api('/notifications/read','POST',{});await refresh()}),'secondary')}<div className="list">{notifs.length?notifs.map(n=><button key={n.id} className={'notice '+(!n.read_at?'unread':'')} onClick={()=>n.vehicle_id?show(n.vehicle_id):go('appointments')}><b>{ev(n.event)}</b><small>{formatEventDetail(n.event,n.detail,stat)}</small><small>{dateFmt(n.created_at,lang)}</small></button>):<p className="empty">{t('noNotifications')}</p>}</div></>}
 {page==='profile'&&<Profile user={user} t={t} lang={lang} L={L} run={run} notify={notify} refresh={refresh} update={U} logout={()=>run(async()=>{await api('/logout','POST',{});clearSession();window.dispatchEvent(new Event('workshop-logout'))})}/>}
 </main><nav className="nav">{[['home',Home],['jobs',BriefcaseBusiness],['appointments',CalendarDays],['profile',UserRound]].map(([k,I])=><button key={k} className={page===k?'active':''} onClick={()=>go(k)}><I size={23}/><span>{t(k)}</span></button>)}</nav></div>
}
function Intake({t,run,setError,onSave}){
 const [f,S]=useState({...emptyForm,scope:['']}),[scanning,A]=useState(false),[scanResult,SR]=useState(null),[images,SI]=useState([]),[preparing,SP]=useState(false);const update=(k,v)=>S(o=>({...o,[k]:v}));
 useEffect(()=>{warmScanner().catch(()=>{})},[]);
 const addImages=async e=>{const chosen=Array.from(e.target.files).slice(0,4-images.length);e.target.value='';SP(true);try{const results=[];for(const file of chosen)results.push(await prepareAttachment(file,{imageOnly:true}));SI(old=>[...old,...results].slice(0,4))}catch(err){setError(err.message==='fileTooBig'?'fileTooBig':'INVALID_FILE')}finally{SP(false)}};
 const scan=async e=>{const file=e.target.files?.[0];if(!file)return;e.target.value='';A(true);SR(null);setError('');try{const out=await scanJobCard(file);SR(out);const {reviewFields,...values}=out;S(o=>({...o,...values,make:values.make||o.make,scope:values.scope.length?values.scope:['']}))}catch{setError('scanError')}finally{A(false)}};
 return <><h1>{t('scan')}</h1><p className="muted">{t('scanHelp')}</p><label className="scan-box"><Camera size={38}/><b>{scanning?t('scanning'):t('capture')}</b><input type="file" accept="image/*" capture="environment" onChange={scan} disabled={scanning}/></label><h2>{t('confirm')}</h2>{scanResult&&<div className="panel scan-review"><b>{t('scanReview')}</b><small>{['order_number','mileage','make','model','license','vin','scope'].filter(k=>Array.isArray(scanResult[k])?!scanResult[k].length:!scanResult[k]).map(k=>t(k)).join(' · ')||t('scanAll')}</small>{scanResult.reviewFields?.length>0&&<small className="scan-warning" role="status"><b>{t('scanUncertain')}</b> {scanResult.reviewFields.map(k=>t(k)).join(' · ')}</small>}</div>}<form onSubmit={e=>{e.preventDefault();if(!preparing)onSave({...f,order_number:f.order_number.toUpperCase(),scope:f.scope.filter(s=>s.trim()),mileage:Number(f.mileage),supporting_images:images})}}>{['order_number','mileage','make','model','license','vin'].map(k=><label key={k} className={scanResult?.reviewFields?.includes(k)?'scan-field-review':undefined}>{t(k)}{k==='make'?<select value={f[k]} onChange={e=>update(k,e.target.value)}>{brands.map(b=><option key={b}>{b}</option>)}</select>:<input required dir={['order_number','vin','license','mileage'].includes(k)?'ltr':undefined} value={f[k]} onChange={e=>update(k,e.target.value)} type={k==='mileage'?'number':'text'} min={k==='mileage'?0:undefined} pattern={k==='order_number'?'[Ss][Oo][0-9]{6}':undefined} placeholder={k==='order_number'?'SO123456':t(k)}/>}</label>)}<Toggle label={t('waiting')} sub={t('waitingHelp')} checked={f.waiting} onChange={v=>update('waiting',v)}/><h2>{t('scope')}</h2><p className="muted">{t('scopeHelp')}</p>{f.scope.map((v,i)=><div className={'scope-entry'+(scanResult?.reviewFields?.includes('scope')?' scan-field-review':'')} key={i}><input required value={v} onChange={e=>update('scope',f.scope.map((s,j)=>j===i?e.target.value:s))} placeholder={t('scope')}/>{f.scope.length>1&&<button type="button" className="icon-button" onClick={()=>update('scope',f.scope.filter((_,j)=>j!==i))}><Trash2 size={18}/></button>}</div>)}<button type="button" className="btn secondary" onClick={()=>update('scope',[...f.scope,''])}><Plus size={18}/>{t('addItem')}</button><Accordion title={t('supportingImages')+' ('+images.length+')'} sub={t('optional')}><label className="btn secondary"><Image size={18}/>{t('photo')}<input hidden type="file" accept="image/*" multiple disabled={preparing||images.length>=4} onChange={addImages}/></label><small>{t('imageCompressionHelp')}</small>{images.map((file,i)=><div className="attachment-preview" key={i}><img className="support-photo" src={file.data} alt={file.name}/><button type="button" className="btn secondary" disabled={preparing} onClick={()=>SI(old=>old.filter((_,j)=>i!==j))}><Trash2 size={16}/>{t('removePhoto')}</button></div>)}{preparing&&<small>{t('preparingFiles')}</small>}</Accordion><button className="btn primary" disabled={scanning||preparing}>{t('sendWorkshop')}</button></form></>
}
function Toggle({label,sub,checked,onChange}){return <div className="toggle-row"><div><b>{label}</b>{sub&&<small>{sub}</small>}</div><button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={()=>onChange(!checked)} className={'switch '+(checked?'on':'')}><span/></button></div>}
function Job({detail,user,t,stat,ev,lang,run,action,sync,setError,busy,back,notify}){
 const {vehicle:v,work,assignments,findings,timeline}=detail;const [employees,Em]=useState([]),[taskOwners,To]=useState({}),[tab,T]=useState('detail'),[editing,Ed]=useState(false),[finding,Fn]=useState(null),[note,No]=useState(''),[files,Fi]=useState([]),[rec,R]=useState(false),[attachment,At]=useState(null),[preparing,Prep]=useState(0),[sending,Send]=useState(false),[sent,Sent]=useState(false);const recorder=useRef(null),sendLock=useRef(false);
 useEffect(()=>{if(isOne(user,'leader','supervisor','manager'))api('/employees').then(Em).catch(()=>{})},[user.id]);
 const status=v.status, manage=isOne(user,'advisor','manager'),leader=isOne(user,'leader','supervisor','manager');
 const ab=(k,a,extra={})=><button className="btn primary" disabled={busy} onClick={()=>action(a,extra)}>{t(k)}</button>;
 const loadFile=async f=>{Prep(n=>n+1);try{const value=await prepareAttachment(f);Fi(old=>[...old,value].slice(0,4))}catch(e){setError(e.message==='fileTooBig'?'fileTooBig':'INVALID_FILE')}finally{Prep(n=>n-1)}};

 const record=async()=>{if(rec){recorder.current.stop();R(false);return}try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const r=new MediaRecorder(stream);let chunks=[];r.ondataavailable=e=>chunks.push(e.data);r.onstop=async()=>{try{const blob=new Blob(chunks,{type:r.mimeType||'audio/webm'});const ext=blob.type.includes('mp4')?'m4a':blob.type.includes('ogg')?'ogg':'webm';await loadFile(new File([blob],'voice-note.'+ext,{type:blob.type}))}finally{stream.getTracks().forEach(t=>t.stop());Prep(n=>n-1)}};recorder.current=r;r.start();Prep(n=>n+1);R(true)}catch{setError('recordError')}};
 const submitFinding=()=>{if(sendLock.current||preparing||rec)return;sendLock.current=true;Send(true);Sent(false);return run(async()=>{try{
  if(JSON.stringify({kind:finding,note,files}).length>12_000_000)throw new Error('FILE_TOO_LARGE');
  await api('/vehicles/'+v.id+'/findings','POST',{kind:finding,note,files});
  // Only acknowledge after the API has committed the finding and attachments.
  Fn(null);No('');Fi([]);Sent(true);notify('findingSent');
  await sync();
 }finally{sendLock.current=false;Send(false)}})};
 const done=work.filter(w=>w.completed_at).length;
 return <><div className="section-head"><h1>{t('details')}</h1><button className="icon-button" aria-label={t('back')} onClick={back}>{lang==='ar'?<ArrowRight/>:<ArrowLeft/>}</button></div><div className="vehicle-card static"><div className="vehicle-top"><span className="car-icon" style={{background:colors[v.make],color:v.make==='Skoda'?'#111':'white'}}><CarFront/></span><div className="identity"><span>{v.make} {v.model}</span><strong dir="ltr">{v.license}</strong><small dir="ltr">{v.order_number}</small></div></div><VehicleStatus v={v} t={t} stat={stat} allowAdditional={user.role!=='quality'}/></div><div className="panel"><b>{t('details')}</b><small dir="ltr">VIN {v.vin} · {v.mileage.toLocaleString('en-US')} km</small><small>{t('updated')} · {dateFmt(v.updated_at,lang)}</small></div>{manage&&!['ready','washing','delivered'].includes(status)?<Toggle label={t('waiting')} sub={t('waitingHelp')} checked={v.waiting} onChange={waiting=>action('waiting',{waiting})}/>:v.waiting&&<div className="waiting-badge">{t('waiting')}</div>}
 {manage&&<div className="tabs"><button className={tab==='detail'?'active':''} onClick={()=>T('detail')}>{t('detail')}</button><button className={tab==='timeline'?'active':''} onClick={()=>T('timeline')}>{t('timeline')}</button></div>}
 {tab==='timeline'&&manage?<div className="timeline"><h2>{t('timeline')}</h2>{timeline.length?timeline.map(e=><div key={e.id}><span className="dot"/><div><b>{ev(e.event)}</b><small>{e.name} · {dateFmt(e.occurred_at,lang)}</small>{e.detail&&<p>{formatEventDetail(e.event,e.detail,stat)}</p>}</div></div>):<p>{t('noTimeline')}</p>}</div>:<>
 {!(leader&&['workshop','assigned','in_progress'].includes(status)&&(status==='workshop'||editing))&&<> <h2>{t('scope')}</h2><div className="progress-label">{done} / {work.length} {t('tasks')}</div><div className="progress"><span style={{width:work.length?100*done/work.length+'%':'0%'}}/></div>{work.map(w=><label className="check-row" key={w.id}><input type="checkbox" checked={!!w.completed_at} disabled={user.role!=='technician'||!['assigned','in_progress'].includes(status)||!!w.assignee_id&&w.assignee_id!==user.id} onChange={e=>run(async()=>{await api('/vehicles/'+v.id+'/check','POST',{id:w.id,done:e.target.checked});await sync()})}/><span>{w.description}{w.assignee_id&&<small className="task-owner">{assignments.find(a=>a.employee_id===w.assignee_id)?.name||employees.find(e=>e.id===w.assignee_id)?.name||t('assigned')}</small>}</span></label>)}</>}
 {leader&&['workshop','assigned','in_progress'].includes(status)&&<>{status==='workshop'||editing?<div className="panel"><h3>{t('assignScope')}</h3>{!employees.length&&<small>{t('noStaff')}</small>}{work.map(w=><label key={w.id} className="scope-assignment-row">{w.description}<select value={taskOwners[w.id]??w.assignee_id??''} onChange={e=>To(o=>({...o,[w.id]:e.target.value}))}><option value="">{t('selectTech')}</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>)}<button className="btn primary" disabled={!work.length||work.some(w=>!employees.some(e=>e.id===(taskOwners[w.id]??w.assignee_id)))||busy} onClick={async()=>{const saved=await action('assign',{work_assignments:work.map(w=>({id:w.id,employee_id:taskOwners[w.id]??w.assignee_id}))});if(saved){Ed(false);To({})}}}>{t('assign')}</button>{editing&&<button className="btn secondary" onClick={()=>{Ed(false);To({})}}>{t('cancel')}</button>}</div>:<button className="btn secondary" onClick={()=>{To({});Ed(true)}}>{t('reassignScope')}</button>}</>}
 {detail.supporting_images?.length>0&&<Accordion title={t('supportingImages')+' ('+detail.supporting_images.length+')'}>{detail.supporting_images.map(a=><AttachmentPreview key={a.id} a={a} t={t} endpoint="/vehicle-images/" onOpen={(file,id)=>file?At(file):run(async()=>At(await api('/vehicle-images/'+id)))}/>)}</Accordion>}
 {user.role!=='quality'&&<>{sent&&<div className="success" role="status"><Check size={18}/> {t('findingSent')}</div>}{['finding','support'].map(kind=>{const items=findings.filter(f=>f.kind===kind);if(kind==='support'&&!items.length)return null;return <Accordion key={kind} title={(kind==='finding'?t('additionalWork'):t('supportRequest'))+' ('+items.length+')'} className={kind==='finding'&&items.length>0?'additional-accordion':''}>{items.length?items.map(f=><div key={f.id} className="panel"><b>{f.kind==='support'?t('support'):t('finding')} · {f.name}</b><small>{dateFmt(f.created_at,lang)}</small><p>{f.note}</p>{f.attachments.map(a=><AttachmentPreview key={a.id} a={a} t={t} onOpen={(file,id)=>file?At(file):run(async()=>At(await api('/attachments/'+id)))}/>)}{user.role==='support'&&f.kind==='support' &&f.status==='open'&&<button className="btn primary" onClick={()=>run(async()=>{await api('/findings/'+f.id+'/accept','POST',{});await sync()})}>{t('accept')}</button>}</div>):<p className="muted">{t('noFindings')}</p>}</Accordion>})}</>}
 {attachment&&<div className="modal" onClick={()=>At(null)}><div className="modal-body" onClick={e=>e.stopPropagation()}>{attachment.mime.startsWith('image/')?<img src={attachment.data} alt={attachment.filename}/>:<audio src={attachment.data} controls/>}<button className="btn secondary" onClick={()=>At(null)}>{t('cancel')}</button></div></div>}
 {canAddAdditionalWork(user.role,status)&&!finding&&<div className="actions"><button type="button" className="btn secondary" disabled={busy||sending} onClick={()=>{Sent(false);Fn('finding')}}><Plus size={18}/>{t('addAdditionalWork')}</button>{user.role==='technician'&&<button type="button" className="btn secondary" disabled={busy||sending} onClick={()=>{Sent(false);Fn('support')}}><Headphones size={18}/>{t('supportRequest')}</button>}</div>}
 {finding&&<div className="panel"><h2>{t(finding==='support'?'supportRequest':'addAdditionalWork')}</h2><textarea maxLength={4000} placeholder={t('note')} value={note} onChange={e=>No(e.target.value)}/><label className="btn secondary"><Image size={18}/>{t('photo')}<input hidden type="file" accept="image/*,audio/*" disabled={sending||rec} multiple onChange={e=>Array.from(e.target.files).forEach(loadFile)}/></label><button className="btn secondary" onClick={record} disabled={sending}><Mic size={18}/>{t(rec?'stop':'voice')}</button><small>{t('uploadInstruction')}</small>{files.map((f,i)=><div key={i} className="assignment"><small>{f.name}</small><button onClick={()=>Fi(old=>old.filter((_,j)=>i!==j))}>×</button></div>)}<button className="btn primary" disabled={busy||sending||preparing>0||rec||(!note.trim()&&!files.length)} onClick={submitFinding}>{t(sending?'sending':preparing?'preparingFiles':'send')}</button><button className="btn secondary" disabled={sending||rec||preparing>0} onClick={()=>{Fn(null);No('');Fi([])}}>{t('cancel')}</button></div>}
 <div className="actions">{status==='received'&&leader&&ab('handover','handover')}{status==='assigned'&&user.role==='technician'&&ab('start','start')}{status==='in_progress'&&user.role==='technician'&&ab('finish','finish')}{status==='quality'&&user.role==='quality'&&<><textarea placeholder={t('qcNote')} value={note} onChange={e=>No(e.target.value)}/>{ab(v.waiting?'release':'sendToWash','release',{note,expected_waiting:v.waiting})}<button className="btn secondary" onClick={()=>action('return',{note})}>{t('return')}</button></>}{status==='washing'&&user.role==='washing'&&ab('washed','washed')}{status==='ready'&&manage&&ab('deliver','deliver')}{manage&&<button className="btn danger secondary" onClick={()=>{if(window.confirm(t('archiveConfirm')))action('archive')}}>{t('archive')}</button>}</div>{canOverrideStages(user.role)&&<StageOverride vehicle={v} t={t} stat={stat} run={run} sync={sync} busy={busy} notify={notify}/>}</>}
 </>}
function formatEventDetail(event,detail,stat){
 if(event!=='stage_override')return detail;
 try{const d=JSON.parse(detail);return stat(d.from)+' → '+stat(d.to)+' · '+d.reason}catch{return detail}
}
function StageOverride({vehicle:v,t,stat,run,sync,busy,notify}){
 const [draft,D]=useState(null),[reason,R]=useState(''),[saving,S]=useState(false);
 const stages=workflowStages(v.waiting),current=stageIndex(draft?.status??v.status,v.waiting);
 const changed=draft&&draft.status!==draft.expected_status;
 const stale=draft&&(v.status!==draft.expected_status||v.updated_at!==draft.expected_updated_at);
 const open=()=>{R('');D({status:v.status,expected_status:v.status,expected_updated_at:v.updated_at})};
 const save=()=>run(async()=>{S(true);try{
  await api('/vehicles/'+v.id+'/stage-override','POST',{...draft,reason:reason.trim()});
  D(null);R('');notify('stageSaved');await sync();
 }finally{S(false)}});
 return <div className="stage-override">
 {!draft?<button className="stage-link" type="button" onClick={open}><Settings size={16}/>{t('stageOptions')}</button>:<div className="panel stage-editor">
 <h2>{t('stageCorrection')}</h2><p className="muted">{t('stageCorrectionHelp')}</p>
 {stages.map((s,i)=><label className="check-row" key={s.key}><input type="checkbox" checked={i<=current} disabled={saving||stale} onChange={e=>D(old=>({...old,status:stageSelection(old.status,v.waiting,i,e.target.checked)}))}/><span>{t(s.key)}</span></label>)}
 {v.waiting&&<small className="muted">{t('stageWashingSkipped')}</small>}
 {changed&&<div className="panel stage-change"><small>{t('status')}</small><b>{stat(draft.expected_status)} → {stat(draft.status)}</b><small>{t('stageChecklistUnchanged')}</small></div>}
 <label>{t('stageReason')}<textarea maxLength={500} rows={2} value={reason} onChange={e=>R(e.target.value)} disabled={saving||stale} placeholder={t('stageReasonPlaceholder')}/></label>
 {stale&&<p role="alert" className="muted">{t('STAGE_CHANGED')}</p>}
 <button className="btn primary" disabled={!changed||!reason.trim()||stale||busy||saving} onClick={save}>{t('save')}</button>
 <button className="btn secondary" disabled={saving} onClick={()=>D(null)}>{t('cancel')}</button></div>}
 </div>
}
function AdminVehicle({detail,t,stat,ev,lang,run,sync,busy,back,notify}){
 const v=detail.vehicle;
 return <><div className="section-head"><h1>{t('details')}</h1><button className="icon-button" aria-label={t('back')} onClick={back}>{lang==='ar'?<ArrowRight/>:<ArrowLeft/>}</button></div>
 <div className="vehicle-card static"><div className="vehicle-top"><span className="car-icon" style={{background:colors[v.make]||colors.Other,color:v.make==='Skoda'?'#111':'white'}}><CarFront/></span><div className="identity"><span>{v.make} {v.model}</span><strong dir="ltr">{v.license}</strong><small dir="ltr">{v.order_number}</small></div></div><VehicleStatus v={v} t={t} stat={stat}/></div>
 <div className="timeline"><h2>{t('timeline')}</h2>{detail.timeline.length?detail.timeline.map(e=><div key={e.id}><span className="dot"/><div><b>{ev(e.event)}</b><small>{e.name} · {dateFmt(e.occurred_at,lang)}</small>{e.detail&&<p>{formatEventDetail(e.event,e.detail,stat)}</p>}</div></div>):<p>{t('noTimeline')}</p>}</div>
 <StageOverride vehicle={v} t={t} stat={stat} run={run} sync={sync} busy={busy} notify={notify}/></>
}
function Appointments({t,lang,user,run,notify}){
 const [day,S]=useState(0),[rows,R]=useState([]),[editing,E]=useState(false),[counts,C]=useState({Audi:0,Volkswagen:0,Skoda:0,Other:0}),[loading,L]=useState(true),[loaded,Ready]=useState(false),[saving,B]=useState(false),[editDate,ED]=useState(null);
 const load=async()=>{L(true);try{R(await api('/appointments'));Ready(true)}finally{L(false)}};
 useEffect(()=>{run(load)},[]);
 const d=localDay(day);const canEdit=canEditAppointments(user.role);
 const values=Object.fromEntries(brands.map(b=>[b,rows.find(r=>r.day===d&&r.brand===b)?.count||0]));
 const date=new Intl.DateTimeFormat(lang==='ar'?'ar-JO':'en-GB',{dateStyle:'medium',timeZone:'Asia/Amman',numberingSystem:'latn'}).format(new Date(d+'T12:00:00'));
 const save=()=>run(async()=>{B(true);try{await api('/appointments','POST',{day:editDate,counts});E(false);ED(null);await load();notify('published')}finally{B(false)}});
 return <><h1>{t('appointments')}</h1><div className="tabs">{[0,1].map(i=><button key={i} className={day===i?'active':''} disabled={saving} onClick={()=>{S(i);E(false);ED(null)}}>{t(i?'tomorrow':'today')}</button>)}</div><h2><CalendarDays size={20}/> {t(day?'tomorrow':'today')}</h2><p className="muted">{date} · {Object.values(editing?counts:values).reduce((a,b)=>a+(Number(b)||0),0)} {t('total')}</p><div className="appointment-grid">{brands.map(b=><div key={b} className="appointment" style={{borderColor:colors[b]}}><b><CarFront size={18}/>{t(b)}</b>{editing?<input type="number" inputMode="numeric" min={0} max={1000} step={1} aria-label={t(b)} value={counts[b]} disabled={saving} onChange={e=>C(o=>({...o,[b]:e.target.value===''?'':Number(e.target.value)}))}/>:<strong>{loaded?values[b]:'—'}</strong>}<small>{t('appointments')}</small></div>)}</div>{loading&&<div className="panel muted">{t('loading')}</div>}{loaded&&!loading&&!rows.some(r=>r.day===d)&&!editing&&<div className="panel muted">{t(day?'tomorrowNoPlan':'todayNoPlan')}</div>}{!loaded&&!loading&&<button className="btn secondary" onClick={()=>run(load)}>{t('reload')}</button>}{canEdit&&loaded&&(!editing?<button className="btn primary" disabled={loading||saving} onClick={()=>{C(values);ED(d);E(true)}}>{t('edit')}</button>:<><button className="btn primary" disabled={saving||!validAppointmentCounts(counts,brands)||editDate!==d} onClick={save}>{t('save')}</button><button className="btn secondary" disabled={saving} onClick={()=>{E(false);ED(null)}}>{t('cancel')}</button></>)}</>
}
function Profile({user,t,lang,L,logout,run,notify,refresh}){
 return <><h1>{t('profile')}</h1><div className="panel"><b>{user.name}</b><small>{t(roleLabel[user.role]||user.role)} · {user.brand}</small><small>{t('employee_no')}: {user.employee_no}</small></div>{user.role==='manager'&&<Delegation t={t} lang={lang} run={run} notify={notify} refresh={refresh}/>}<h2>{t('language')}</h2><div className="tabs"><button className={lang==='en'?'active':''} onClick={()=>L('en')}>English</button><button className={lang==='ar'?'active':''} onClick={()=>L('ar')}>العربية</button></div><PushSettings api={api} lang={lang} t={t} user={user}/><InstallApp lang={lang}/><button className="btn secondary danger" onClick={logout}><LogOut size={18}/>{t('logout')}</button></>
}
function Delegation({t,lang,run,notify,refresh}){
 const [data,D]=useState(null),[leader,L]=useState(''),[until,U]=useState(''),[saving,S]=useState(false);
 const load=async()=>D(await api('/review-delegation'));
 useEffect(()=>{run(load)},[]);
 const save=delegate_id=>run(async()=>{S(true);try{await api('/review-delegation','POST',{delegate_id,until:delegate_id?(until||null):null});await load();await refresh();notify(delegate_id?'delegationSaved':'delegationEnded');L('');U('')}finally{S(false)}});
 return <><h2>{t('delegateReview')}</h2><div className="panel">
 {data?.delegation?<><b>{t('delegatedTo')} {data.delegation.delegate_name}</b><small>{data.delegation.expires_at?t('delegationEnds')+' '+dateFmt(data.delegation.expires_at,lang):t('untilCancelled')}</small><button className="btn secondary" disabled={saving} onClick={()=>save(null)}>{t('endDelegation')}</button></>:<><p className="muted">{t('delegationHelp')}</p><label>{t('leader')}<select value={leader} onChange={e=>L(e.target.value)}><option value="">{t('selectLeader')}</option>{data?.leaders.map(e=><option key={e.id} value={e.id}>{e.name} · {e.brand}</option>)}</select></label><label>{t('delegationUntil')}<input type="date" min={localDay(0)} value={until} onChange={e=>U(e.target.value)}/></label><button className="btn primary" disabled={!leader||saving||!data} onClick={()=>save(leader)}>{t('delegateReview')}</button>{data&&!data.leaders.length&&<small>{t('noLeaders')}</small>}</>}
 </div></>
}
const defaults=()=>({notifications:true,preferences:Object.fromEntries(eventTypes.map(k=>[k,true]))});
function NotificationControls({t,value,onChange}){
 return <div className="notification-controls"><h3>{t('preferences')}</h3><Toggle label={t('enableNotifications')} checked={value.notifications} onChange={v=>onChange({...value,notifications:v})}/>{value.notifications&&<><h3>{t('notificationEvents')}</h3>{eventTypes.map(k=><Toggle key={k} label={t(eventLabel[k]||k)} checked={value.preferences[k]!==false} onChange={v=>onChange({...value,preferences:{...value.preferences,[k]:v}})}/>)}</>}</div>
}
function VehicleCleanup({t,run,notify,busy,refresh}){
 const [mode,Mode]=useState('all'),[before,Before]=useState(localDay()),[preview,Preview]=useState(null),[deleted,Deleted]=useState(null);
 const selection=()=>({mode,before:mode==='before'?before:null});
 const reset=()=>{Preview(null);Deleted(null)};
 const review=()=>run(async()=>{const data=await api('/admin/vehicle-cleanup/preview','POST',selection());Preview({...selection(),count:data.count});Deleted(null)});
 const erase=()=>run(async()=>{
  if(!preview||preview.count===0)return;
  if(!window.confirm(t('cleanupFinalConfirm')+' '+preview.count+' '+t('vehicleCount')+'?'))return;
  try{const r=await api('/admin/vehicle-cleanup','POST',{mode:preview.mode,before:preview.before,expected_count:preview.count,confirm:true});Preview(null);Deleted(r.deleted);await refresh();notify('cleanupDone')}
  catch(e){Preview(null);throw e}
 });
 return <Accordion title={t('vehicleCleanup')} sub={t('cleanupAdminOnly')}>
  <small>{t('cleanupHelp')}</small>
  <label>{t('cleanupScope')}<select value={mode} disabled={busy} onChange={e=>{Mode(e.target.value);reset()}}><option value="all">{t('cleanupAll')}</option><option value="before">{t('cleanupBefore')}</option></select></label>
  {mode==='before'&&<label>{t('cleanupDate')}<input dir="ltr" type="date" value={before} max={localDay()} min="2000-01-01" disabled={busy} onChange={e=>{Before(e.target.value);reset()}}/><small>{t('cleanupDateHelp')}</small></label>}
  <button type="button" className="btn secondary" disabled={busy||mode==='before'&&!before} onClick={review}>{t('cleanupPreview')}</button>
  {preview&&<div className="panel"><b>{preview.count} {t('vehicleCount')}</b><small>{t('cleanupWarning')}</small>{preview.count>0&&<button type="button" className="btn secondary danger" disabled={busy} onClick={erase}><Trash2 size={18}/>{t('cleanupDelete')}</button>}</div>}
  {deleted!==null&&<small role="status">{t('cleanupDone')} · {deleted}</small>}
 </Accordion>
}
function Admin({t,role,run,notify,user,updateUser,busy,refresh}){
 const [staff,S]=useState([]),[editing,E]=useState(false),[reset,R]=useState(null),[newSettings,NS]=useState(defaults),[notificationEditor,NE]=useState(null),[settings,SET]=useState(defaults),[profileEditor,PE]=useState(null),[showInactive,SI]=useState(false);
 const load=()=>api('/employees').then(S);useEffect(()=>{run(load)},[]);
 return <><h1>{t('employees')}</h1><VehicleCleanup t={t} run={run} notify={notify} busy={busy} refresh={refresh}/><button className="btn primary" onClick={()=>{E(!editing);NS(defaults());NE(null);R(null);PE(null)}}><Plus size={18}/>{t('newEmployee')}</button>
 {editing&&<form className="panel" onSubmit={e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.target));run(async()=>{await api('/employees','POST',{...b,...newSettings});E(false);await load();notify('userCreated')})}}>{['employee_no','name','role','brand','pin'].map(k=><label key={k}>{t(k)}{k==='role'||k==='brand'?<select name={k}>{(k==='role'?roles:brands).map(v=><option key={v} value={v}>{k==='role'?role(v):t(v)}</option>)}</select>:<input name={k} type={k==='pin'?'password':'text'} inputMode={k==='pin'?'numeric':undefined} pattern={k==='pin'?'[0-9]{4,12}':undefined} required/>}</label>)}<NotificationControls t={t} value={newSettings} onChange={NS}/><button className="btn primary">{t('save')}</button><button type="button" className="btn secondary" onClick={()=>E(false)}>{t('cancel')}</button></form>}
 {staff.filter(e=>e.active).map(e=><Accordion key={e.id} title={e.name} sub={e.employee_no+' · '+role(e.role)+' · '+e.brand}><small>{t('notifications')}: {t(e.notifications?'notificationsOn':'notificationsOff')}</small>
 {profileEditor?.id===e.id?<form onSubmit={x=>{x.preventDefault();const b=Object.fromEntries(new FormData(x.target));run(async()=>{const updated=await api('/employees/'+e.id+'/profile','PATCH',b);if(e.id===user.id)updateUser(updated);PE(null);await load();notify('employeeUpdated')})}}>
 {['employee_no','name','role','brand'].map(k=><label key={k}>{t(k)}{k==='role'||k==='brand'?k==='role'&&e.id===user.id?<><select value={e.role} disabled><option value={e.role}>{role(e.role)}</option></select><input type="hidden" name="role" value={e.role}/></>:<select name={k} defaultValue={e[k]}>{(k==='role'?roles:brands).map(v=><option key={v} value={v}>{k==='role'?role(v):t(v)}</option>)}</select>:<input name={k} defaultValue={e[k]} required maxLength={k==='name'?120:32}/>}</label>)}
 <button className="btn primary" disabled={busy}>{t('save')}</button><button type="button" className="btn secondary" onClick={()=>PE(null)}>{t('cancel')}</button>
 </form>:<div className="employee-actions"><button className="btn secondary" disabled={busy} onClick={()=>{PE(e);R(null);NE(null);E(false)}}>{t('editEmployee')}</button>{e.id!==user.id&&<button className="btn secondary danger" disabled={busy} onClick={()=>{if(window.confirm(t('removeEmployeeConfirm')+' '+e.name+'؟'))run(async()=>{await api('/employees/'+e.id+'/deactivate','POST',{});PE(null);R(null);NE(null);await load();notify('employeeRemoved')})}}><Trash2 size={16}/>{t('removeEmployee')}</button>}</div>}

 {reset===e.id?<form onSubmit={x=>{x.preventDefault();const b=Object.fromEntries(new FormData(x.target));run(async()=>{await api('/employees/'+e.id,'PATCH',b);R(null);notify('pinReset')})}}><label>{t('newPin')}<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,12}" required/></label><button className="btn primary">{t('save')}</button><button type="button" className="btn secondary" onClick={()=>R(null)}>{t('cancel')}</button></form>:<button className="btn secondary" onClick={()=>{R(e.id);NE(null);E(false);PE(null)}}>{t('resetPin')}</button>}
 {notificationEditor===e.id?<><NotificationControls t={t} value={settings} onChange={SET}/><button className="btn primary" onClick={()=>run(async()=>{await api('/employees/'+e.id+'/notifications','PATCH',settings);await load();NE(null);notify('notificationsSaved')})}>{t('saveSettings')}</button><button className="btn secondary" onClick={()=>NE(null)}>{t('cancel')}</button></>:<button className="btn secondary" onClick={()=>{SET({notifications:e.notifications,preferences:Object.fromEntries(eventTypes.map(k=>[k,e.preferences?.[k]!==false]))});NE(e.id);R(null);E(false);PE(null)}}><Bell size={18}/>{t('preferences')}</button>}</Accordion>)}
 {staff.some(e=>!e.active)&&<><button className="stage-link" onClick={()=>SI(!showInactive)}><ChevronDown size={16}/>{t('inactiveEmployees')} ({staff.filter(e=>!e.active).length})</button>{showInactive&&staff.filter(e=>!e.active).map(e=><Accordion key={e.id} title={e.name} sub={e.employee_no+' · '+role(e.role)+' · '+e.brand}><button className="btn secondary" disabled={busy} onClick={()=>{if(window.confirm(t('restoreEmployeeConfirm')+' '+e.name+'؟'))run(async()=>{await api('/employees/'+e.id+'/restore','POST',{});await load();notify('employeeRestored')})}}>{t('restoreEmployee')}</button></Accordion>)}</>}</>
}
registerPwa();
createRoot(document.getElementById('root')).render(<App/>);
