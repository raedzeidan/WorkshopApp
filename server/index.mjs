import pg from 'pg';
import {validSubscription,vapidPublic,sendPush} from './push.mjs';
import {appointmentEditors,appointmentDate,validAppointmentCounts} from '../src/appointment-policy.js';
import {canReviewAdditionalWork,canSeeReviewQueue} from '../src/review-policy.js';
import {canOverrideStages,canTargetStage,requiresAssignment,reopenAssignments} from '../src/stage-policy.js';
import {randomBytes,createHash} from 'node:crypto';
const {Pool}=pg;
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:10000,idleTimeoutMillis:30000});
pool.on('error',()=>{});
const roles=['admin','advisor','manager','leader','supervisor','technician','support','quality','washing'];
const brands=['Audi','Volkswagen','Skoda','Other'];
const cats=['electrical','mechanical','tires','recall','maintenance'];
const sha=s=>createHash('sha256').update(s).digest('hex');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const required=(x,n=200)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const allow=(u,...r)=>{if(!r.includes(u.role))fail(403,'FORBIDDEN')};
const query=async(c,s,p=[])=> {
 const track=Array.isArray(c.pushIds)&&/^INSERT INTO notifications\b/i.test(s.trim());
 const rows=(await c.query(track?s+' RETURNING id':s,p)).rows;
 if(track)c.pushIds.push(...rows.map(r=>r.id));return rows;
};
const notificationEvents=['received','handover','assigned','start','task_done','task_reopened','finding','finding_reviewed','stage_override','employee_assignment_withdrawn','support','support_accepted','finish','quality','return','rework','release','washed','deliver','waiting_changed','appointments_published','archived'];
function notificationSettings(b,defaults=false){
 if(defaults&&b.notifications===undefined&&b.preferences===undefined)return {notifications:true,preferences:{}};
 if(typeof b.notifications!=='boolean'||!b.preferences||typeof b.preferences!=='object'||Array.isArray(b.preferences)||Object.entries(b.preferences).some(([k,v])=>!notificationEvents.includes(k)||typeof v!=='boolean'))fail(400,'INVALID_INPUT');
 return {notifications:b.notifications,preferences:Object.fromEntries(notificationEvents.map(k=>[k,b.preferences[k]!==false]))};
}
const publicFields='id,employee_no,name,role,brand,active,notifications,preferences';
const allowedScope=(u)=>['manager','supervisor','quality','washing','support','leader'].includes(u.role);
async function access(c,u,id,lock=false,allowAdmin=false){
 const [v]=await query(c,'SELECT * FROM vehicles WHERE id=$1'+(lock?' FOR UPDATE':''),[id]);
 if(!v||v.status==='archived')fail(404,'NOT_FOUND');
 if(u.role==='advisor'&&v.advisor_id!==u.id&&!(await query(c,"SELECT 1 FROM employees WHERE id=$1 AND role='manager'",[v.advisor_id])).length)fail(403,'FORBIDDEN');
 if(u.role==='technician'&&!(await query(c,'SELECT 1 FROM assignments WHERE vehicle_id=$1 AND employee_id=$2 AND withdrawn_at IS NULL',[id,u.id])).length)fail(403,'FORBIDDEN');
 if(!allowedScope(u)&&!['advisor','technician'].includes(u.role)&&!(allowAdmin&&u.role==='admin'))fail(403,'FORBIDDEN');
 return v;
}
async function event(c,u,v,event,detail='',targets=[]){
 await query(c,'INSERT INTO vehicle_events(vehicle_id,actor_id,event,detail) VALUES($1,$2,$3,$4)',[v.id,u.id,event,detail]);
 await query(c,`INSERT INTO notifications(employee_id,vehicle_id,event,detail)
 SELECT e.id,$1::uuid,$2::text,$3::text FROM employees e WHERE e.active AND e.id<>$4::uuid AND e.notifications
 AND COALESCE((e.preferences->>($2::text))::boolean,true)
 AND (e.id=$5::uuid OR e.id=$6::uuid OR e.role=ANY($7::text[]) OR e.id IN(SELECT employee_id FROM assignments WHERE vehicle_id=$1::uuid AND withdrawn_at IS NULL))`,[v.id,event,detail,u.id,v.advisor_id,v.leader_id,targets]);
}
// Lock the singleton on writes so delegation and review cannot race.
async function reviewDelegation(c,lock=false){
 if(lock)await query(c,'SELECT singleton FROM workshop_review_delegation WHERE singleton FOR UPDATE');
 const [d]=await query(c,`SELECT d.delegate_id,d.delegated_by,d.expires_at,e.name AS delegate_name
 FROM workshop_review_delegation d JOIN employees e ON e.id=d.delegate_id
 WHERE d.singleton AND e.active AND e.role='leader' AND (d.expires_at IS NULL OR d.expires_at>now())`);
 return d||null;
}
async function targetedNotice(c,v,eventName,detail,ids,managerDefault,actor){
 await query(c,`INSERT INTO notifications(employee_id,vehicle_id,event,detail)
 SELECT e.id,$1::uuid,$2::text,$3::text FROM employees e
 WHERE e.active AND e.notifications AND e.id<>$4::uuid AND COALESCE((e.preferences->>($2::text))::boolean,true)
 AND (e.id=ANY($5::uuid[]) OR ($6::boolean AND e.role='manager'))`,[v.id,eventName,detail,actor,ids.filter(Boolean),managerDefault]);
}
async function findingNotice(c,u,v,kind,note,delegation,authorId){
 await query(c,'INSERT INTO vehicle_events(vehicle_id,actor_id,event,detail) VALUES($1,$2,$3,$4)',[v.id,u.id,kind,note]);
 const ids=kind==='finding'?[v.advisor_id,delegation?.delegate_id]:[v.advisor_id,authorId];
 await targetedNotice(c,v,kind,note,ids,kind==='finding'&&!delegation,u.id);
}
async function reviewQueue(u){
 const delegation=await reviewDelegation(pool);
 if(!canSeeReviewQueue(u,delegation))return {delegation: null,can_review:false,visible:false,items:[]};
 const items=await query(pool,`SELECT f.id,f.vehicle_id,f.note,f.created_at,e.name AS author_name,v.order_number,v.license,v.make,v.model,
 (SELECT count(*)::int FROM attachments a WHERE a.finding_id=f.id) AS attachment_count
 FROM findings f JOIN vehicles v ON v.id=f.vehicle_id JOIN employees e ON e.id=f.author_id
 WHERE f.kind='finding' AND f.reviewed_at IS NULL AND v.status<>'archived' ORDER BY f.created_at DESC`);
 return {delegation,can_review:canReviewAdditionalWork(u,delegation),visible:true,items};
}
async function setReviewDelegation(u,b){
 allow(u,'manager');
 if(b.delegate_id!==null&&(!required(b.delegate_id,36)||!/^\d{4}-\d{2}-\d{2}$/.test(b.until||'')&&b.until!==null))fail(400,'INVALID_INPUT');
 return tx(async c=>{
  await reviewDelegation(c,true);
  let expiry=null;
  if(b.delegate_id!==null){
   const [e]=await query(c,"SELECT id FROM employees WHERE id=$1 AND active AND role='leader'",[b.delegate_id]);if(!e)fail(400,'INVALID_INPUT');
   if(b.until!==null){
    const [row]=await query(c,"SELECT (($1::date+1)::timestamp AT TIME ZONE 'Asia/Amman') AS expires_at WHERE $1::date >= (now() AT TIME ZONE 'Asia/Amman')::date",[b.until]);
    if(!row)fail(400,'INVALID_INPUT');expiry=row.expires_at;
   }
  }
  await query(c,'UPDATE workshop_review_delegation SET delegate_id=$1,delegated_by=$2,expires_at=$3,updated_at=now() WHERE singleton',[b.delegate_id,u.id,expiry]);
  // Pending work transfers immediately; send one reminder per vehicle to the new reviewer.
  const pending=await query(c,`SELECT DISTINCT v.id,v.order_number FROM vehicles v JOIN findings f ON f.vehicle_id=v.id WHERE f.kind='finding' AND f.reviewed_at IS NULL AND v.status<>'archived'`);
  for(const v of pending)await targetedNotice(c,v,'finding',v.order_number,[b.delegate_id],b.delegate_id===null,u.id);
  return {delegation:await reviewDelegation(c)};
 });
}
async function markFindingReviewed(u,id){
 return tx(async c=>{
  const delegation=await reviewDelegation(c,true);if(!canReviewAdditionalWork(u,delegation))fail(403,'FORBIDDEN');
  const [f]=await query(c,"SELECT * FROM findings WHERE id=$1 AND kind='finding'",[id]);if(!f)fail(404,'NOT_FOUND');
  const v=await access(c,u,f.vehicle_id,true);
  const [updated]=await query(c,"UPDATE findings SET reviewed_at=now(),reviewed_by=$2 WHERE id=$1 AND reviewed_at IS NULL RETURNING *",[id,u.id]);
  if(!updated)return f;
  await findingNotice(c,u,v,'finding_reviewed',v.order_number,delegation,f.author_id);return updated;
 });
}
async function dispatchPush(ids){
 if(!ids.length||!vapidPublic())return;
 const subs=await query(pool,`SELECT DISTINCT p.endpoint,p.p256dh,p.auth,p.lang FROM push_subscriptions p JOIN employees e ON e.id=p.employee_id JOIN sessions s ON s.token_hash=p.session_hash AND s.employee_id=p.employee_id JOIN notifications n ON n.employee_id=p.employee_id WHERE n.id=ANY($1::bigint[]) AND s.expires_at>now() AND e.active AND e.notifications AND COALESCE((e.preferences->>n.event)::boolean,true) AND NOT(e.role='quality' AND n.event IN ('finding','finding_reviewed','support','support_accepted'))`,[ids]);
 await Promise.allSettled(subs.map(async sub=>{const status=await sendPush(sub,{title:'WorkshopApp',body:sub.lang==='ar'?'لديك إشعار جديد في الورشة':'You have a new workshop notification'});if(status===404||status===410)await query(pool,'DELETE FROM push_subscriptions WHERE endpoint=$1 AND p256dh=$2',[sub.endpoint,sub.p256dh])}));
}
async function tx(fn){const c=await pool.connect();let out,ids;c.pushIds=[];try{await c.query('BEGIN');out=await fn(c);await c.query('COMMIT');ids=c.pushIds}catch(e){await c.query('ROLLBACK');throw e}finally{delete c.pushIds;c.release()}try{await dispatchPush(ids)}catch{console.warn('push delivery unavailable')}return out}
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const respond=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json;charset=utf-8'}});
async function body(req){if(Number(req.headers.get('content-length')||0)>12_000_000)fail(413,'FILE_TOO_LARGE');const t=await req.text();if(t.length>12_000_000)fail(413,'FILE_TOO_LARGE');try{return JSON.parse(t)}catch{fail(400,'INVALID_INPUT')}}
async function auth(req){const tok=req.headers.get('authorization')?.replace(/^Bearer /,'');if(!tok||tok.length!==64)fail(401,'UNAUTHORIZED');const [u]=await query(pool,`SELECT e.${publicFields.split(',').join(',e.')} FROM employees e JOIN sessions s ON e.id=s.employee_id WHERE s.token_hash=$1 AND s.expires_at>now() AND e.active`,[sha(tok)]);if(!u)fail(401,'UNAUTHORIZED');return u}
async function login(req){const b=await body(req);if(!required(b.employee_no,32)||!/^\d{4,12}$/.test(b.pin||''))fail(400,'INVALID_LOGIN');const limitKey=sha('login:'+b.employee_no.toLowerCase());const result=await tx(async c=>{
 const [lim]=await query(c,`INSERT INTO login_limits(key,attempts) VALUES($1,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_limits.window_started<now()-interval '15 minutes' THEN 1 ELSE login_limits.attempts+1 END,window_started=CASE WHEN login_limits.window_started<now()-interval '15 minutes' THEN now() ELSE login_limits.window_started END RETURNING attempts`,[limitKey]);
 if(lim.attempts>5)return {error:'TRY_LATER',status:429};
 const [e]=await query(c,`SELECT ${publicFields},pin_hash,locked_until,(pin_hash=crypt($2,pin_hash)) AS valid FROM employees WHERE employee_no=$1 FOR UPDATE`,[b.employee_no,b.pin]);
 if(!e||!e.active||!e.valid||e.locked_until&&new Date(e.locked_until)>new Date())return {error:'INVALID_LOGIN',status:401};
 const token=randomBytes(32).toString('hex');await query(c,"INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,'infinity'::timestamptz)",[sha(token),e.id]);await query(c,'UPDATE login_limits SET attempts=0 WHERE key=$1',[limitKey]);delete e.pin_hash;delete e.valid;delete e.locked_until;return {token,user:e};
 });if(result.error)fail(result.status,result.error);return result}
async function listVehicles(u){
 const filter=u.role==='advisor'?" AND (v.advisor_id=$1 OR EXISTS(SELECT 1 FROM employees e WHERE e.id=v.advisor_id AND e.role='manager'))":u.role==='technician'?' AND EXISTS(SELECT 1 FROM assignments a WHERE a.vehicle_id=v.id AND a.employee_id=$1 AND a.withdrawn_at IS NULL)':'';
 if(!allowedScope(u)&&!['advisor','technician','admin'].includes(u.role))return [];
 return query(pool,`SELECT v.*, ${u.role==='quality'?'0':'(SELECT count(*)::int FROM findings f WHERE f.vehicle_id=v.id AND f.kind=\'finding\' AND f.reviewed_at IS NULL)'} AS pending_additional_work, (SELECT count(*)::int FROM work_items w WHERE w.vehicle_id=v.id) AS total_tasks,(SELECT count(*)::int FROM work_items w WHERE w.vehicle_id=v.id AND completed_at IS NOT NULL) AS done_tasks FROM vehicles v WHERE v.status<>'archived'${filter} ORDER BY v.updated_at DESC LIMIT 300`,filter?[u.id]:[]);
}
async function detail(u,id){const v=await access(pool,u,id,false,true);const supporting_images=await query(pool,'SELECT id,mime,filename FROM vehicle_images WHERE vehicle_id=$1 ORDER BY created_at',[id]);if(u.role==='admin'){const [count]=await query(pool,"SELECT count(*)::int AS n FROM findings WHERE vehicle_id=$1 AND kind='finding' AND reviewed_at IS NULL",[id]);v.pending_additional_work=count.n;const timeline=await query(pool,'SELECT ev.*,e.name FROM vehicle_events ev JOIN employees e ON e.id=ev.actor_id WHERE ev.vehicle_id=$1 ORDER BY occurred_at',[id]);return {vehicle:v,supporting_images,timeline,work:[],assignments:[],findings:[],can_review_findings:false}}const work=await query(pool,'SELECT * FROM work_items WHERE vehicle_id=$1 ORDER BY id',[id]);const assignments=await query(pool,'SELECT a.*,e.name FROM assignments a JOIN employees e ON e.id=a.employee_id WHERE a.vehicle_id=$1 AND a.withdrawn_at IS NULL',[id]);const delegation=await reviewDelegation(pool);const findings=u.role==='quality'?[]:await query(pool,`SELECT f.*,e.name,(SELECT name FROM employees WHERE id=f.reviewed_by) AS reviewer_name,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'mime',a.mime,'filename',a.filename)) FROM attachments a WHERE a.finding_id=f.id),'[]') attachments FROM findings f JOIN employees e ON e.id=f.author_id WHERE f.vehicle_id=$1 ORDER BY f.created_at DESC`,[id]);v.pending_additional_work=findings.filter(f=>f.kind==='finding'&&!f.reviewed_at).length;const timeline=['advisor','manager'].includes(u.role)?await query(pool,'SELECT ev.*,e.name FROM vehicle_events ev JOIN employees e ON e.id=ev.actor_id WHERE ev.vehicle_id=$1 ORDER BY occurred_at',[id]):[];return {vehicle:v,supporting_images,work,assignments,findings,timeline,can_review_findings:canReviewAdditionalWork(u,delegation)}}
function validImage(file){return file&&required(file.name,128)&&/^image\/(jpeg|png|webp)$/.test(file.mime)&&required(file.data,2_100_000)&&file.data.startsWith('data:'+file.mime+';base64,')&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(file.data)}
async function createVehicle(u,b){allow(u,'advisor','manager');if(!/^SO\d{6}$/.test(b.order_number)||!Number.isInteger(Number(b.mileage))||Number(b.mileage)<0||!brands.includes(b.make)||!required(b.model,120)||!required(b.license,32)||!required(b.vin,32)||!Array.isArray(b.scope)||!b.scope.length||b.scope.length>100||b.scope.some(s=>!required(s,500)))fail(400,'INVALID_INPUT');
 const images=b.supporting_images??[];if(!Array.isArray(images)||images.length>4||!images.every(validImage))fail(400,'INVALID_FILE');
 return tx(async c=>{const [v]=await query(c,'INSERT INTO vehicles(order_number,mileage,make,model,license,vin,waiting,advisor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[b.order_number,Number(b.mileage),b.make,b.model.trim(),b.license.trim(),b.vin.trim(),!!b.waiting,u.id]);for(const s of b.scope)await query(c,'INSERT INTO work_items(vehicle_id,description) VALUES($1,$2)',[v.id,s.trim()]);for(const file of images)await query(c,'INSERT INTO vehicle_images(vehicle_id,author_id,mime,filename,data) VALUES($1,$2,$3,$4,$5)',[v.id,u.id,file.mime,file.name,file.data]);await event(c,u,v,'received',v.order_number,['leader','supervisor','manager']);return v})}
const transitions={
 received:{handover:['leader','supervisor','manager','workshop']},
 workshop:{assign:['leader','supervisor','manager','assigned']},
 assigned:{start:['technician','in_progress']},
 in_progress:{finish:['technician','leader_review']},
 leader_review:{quality:['leader','supervisor','manager','quality'],rework:['leader','supervisor','manager','assigned']},
 quality:{release:['quality','washing'],return:['quality','leader_review']},
 washing:{washed:['washing','ready']},
 ready:{deliver:['advisor','manager','delivered']}
};
async function changeVehicle(u,id,b){return tx(async c=>{const v=await access(c,u,id,true);const a=b.action;
 if(a==='archive'){allow(u,'advisor','manager');await query(c,"UPDATE vehicles SET status='archived',updated_at=now() WHERE id=$1",[id]);await event(c,u,v,'archived','',['manager']);return {status:'archived'}}
 if(a==='waiting'){allow(u,'advisor','manager');if(['delivered','archived','ready','washing'].includes(v.status))fail(409,'INVALID_STATE');await query(c,'UPDATE vehicles SET waiting=$2,updated_at=now() WHERE id=$1',[id,!!b.waiting]);await event(c,u,v,'waiting_changed',b.waiting?'on':'off',['leader','manager']);return {status:v.status}}
 if(a==='assign'||a==='reassign'){
 allow(u,'leader','supervisor','manager');if(!['workshop','assigned','in_progress','leader_review'].includes(v.status)||!Array.isArray(b.assignments)||!b.assignments.length||b.assignments.length>30)fail(400,'INVALID_INPUT');
 for(const x of b.assignments){if(!cats.includes(x.category))fail(400,'INVALID_INPUT');const [e]=await query(c,"SELECT id FROM employees WHERE id=$1 AND role='technician' AND active FOR SHARE",[x.employee_id]);if(!e)fail(400,'INVALID_TECHNICIAN');await query(c,'INSERT INTO assignments(vehicle_id,employee_id,category) VALUES($1,$2,$3) ON CONFLICT(vehicle_id,employee_id,category) DO UPDATE SET withdrawn_at=NULL,completed_at=NULL WHERE assignments.withdrawn_at IS NOT NULL',[id,x.employee_id,x.category]);}
 if(Array.isArray(b.work_assignments))for(const x of b.work_assignments){if(!(await query(c,'SELECT 1 FROM assignments WHERE vehicle_id=$1 AND employee_id=$2 AND withdrawn_at IS NULL',[id,x.employee_id])).length)fail(400,'INVALID_TECHNICIAN');await query(c,'UPDATE work_items SET assignee_id=$3 WHERE vehicle_id=$1 AND id=$2',[id,x.id,x.employee_id]);}
 await query(c,'UPDATE vehicles SET leader_id=$2,categories=(SELECT array_agg(DISTINCT category) FROM assignments WHERE vehicle_id=$1 AND withdrawn_at IS NULL),status=$3,updated_at=now() WHERE id=$1',[id,u.id,v.status==='workshop'?'assigned':v.status]);await event(c,u,{...v,leader_id:u.id},'assigned','',['manager']);return {status:'assigned'}
 }
 const tr=transitions[v.status]?.[a];if(!tr)fail(409,'INVALID_STATE');const next=tr.at(-1);allow(u,...tr.slice(0,-1));let result=next;
 if(a==='start'){await query(c,'UPDATE assignments SET completed_at=NULL WHERE vehicle_id=$1 AND employee_id=$2 AND withdrawn_at IS NULL',[id,u.id]);}
 if(a==='finish'){
 const incomplete=await query(c,'SELECT 1 FROM work_items WHERE vehicle_id=$1 AND completed_at IS NULL AND (assignee_id=$2 OR assignee_id IS NULL)',[id,u.id]);if(incomplete.length)fail(409,'COMPLETE_TASKS');
 await query(c,'UPDATE assignments SET completed_at=now() WHERE vehicle_id=$1 AND employee_id=$2 AND withdrawn_at IS NULL',[id,u.id]);
 if((await query(c,'SELECT 1 FROM assignments WHERE vehicle_id=$1 AND completed_at IS NULL AND withdrawn_at IS NULL',[id])).length||(await query(c,'SELECT 1 FROM work_items WHERE vehicle_id=$1 AND completed_at IS NULL',[id])).length)result='in_progress';
 }
 if(a==='rework'){await query(c,'UPDATE assignments SET completed_at=NULL WHERE vehicle_id=$1 AND withdrawn_at IS NULL',[id]);if(!(await query(c,"SELECT 1 FROM assignments a JOIN employees e ON e.id=a.employee_id WHERE a.vehicle_id=$1 AND a.withdrawn_at IS NULL AND e.active AND e.role='technician' LIMIT 1",[id])).length)result='workshop';}
 if(a==='release'){if(b.expected_waiting!==undefined&&b.expected_waiting!==v.waiting)fail(409,'STAGE_CHANGED');if(v.waiting)result='ready';}
 await query(c,'UPDATE vehicles SET status=$2,updated_at=now() WHERE id=$1',[id,result]);await event(c,u,v,a,b.note?.slice(0,1000)||'',result==='quality'?['quality','manager']:result==='washing'?['washing','manager']:result==='ready'?['advisor','manager']:['leader','supervisor','manager']);return {status:result};
 })}
// Manual stage correction is a distinct operation, never a normal role action.
async function overrideStages(u,id,b){
 if(!canOverrideStages(u.role))fail(403,'FORBIDDEN');
 if(!required(b.reason,500)||typeof b.expected_status!=='string'||typeof b.expected_updated_at!=='string')fail(400,'INVALID_INPUT');
 return tx(async c=>{
  const v=await access(c,u,id,true,true);
  if(v.status!==b.expected_status||new Date(v.updated_at).getTime()!==new Date(b.expected_updated_at).getTime())fail(409,'STAGE_CHANGED');
  if(!canTargetStage(b.status,v.waiting))fail(400,'INVALID_INPUT');
  if(v.status===b.status)return {status:v.status};
  if(requiresAssignment(b.status)&&!(await query(c,"SELECT 1 FROM assignments a JOIN employees e ON a.employee_id=e.id WHERE a.vehicle_id=$1 AND a.withdrawn_at IS NULL AND e.active AND e.role='technician' LIMIT 1",[id])).length)fail(409,'STAGE_NEEDS_ASSIGNMENT');
  // Never fabricate technician checklist completion or timestamps for skipped stages.
  if(reopenAssignments(v.status,b.status,v.waiting))await query(c,'UPDATE assignments SET completed_at=NULL WHERE vehicle_id=$1 AND withdrawn_at IS NULL',[id]);
  await query(c,'UPDATE vehicles SET status=$2,updated_at=now() WHERE id=$1',[id,b.status]);
  const rolesByStatus={received:['leader','supervisor','manager'],workshop:['leader','supervisor','manager'],assigned:['manager'],in_progress:['manager'],leader_review:['leader','manager','supervisor'],quality:['quality','manager'],washing:['washing','manager'],ready:['advisor','manager'],delivered:['manager']};
  await event(c,u,v,'stage_override',JSON.stringify({from:v.status,to:b.status,reason:b.reason.trim()}),rolesByStatus[b.status]);
  return {status:b.status};
 });
}
async function checkTask(u,id,b){allow(u,'technician');return tx(async c=>{const v=await access(c,u,id,true);if(!['assigned','in_progress'].includes(v.status))fail(409,'INVALID_STATE');const [w]=await query(c,'UPDATE work_items SET completed_at=CASE WHEN $3 THEN now() ELSE NULL END,completed_by=CASE WHEN $3 THEN $4::uuid ELSE NULL END WHERE vehicle_id=$1 AND id=$2 AND (assignee_id IS NULL OR assignee_id=$4) RETURNING *',[id,b.id,!!b.done,u.id]);if(!w)fail(404,'NOT_FOUND');await event(c,u,v,b.done?'task_done':'task_reopened',w.description,['leader','manager']);return w})}
async function finding(u,id,b){allow(u,'technician','leader','supervisor','manager','support');if(!['finding','support'].includes(b.kind)||typeof b.note!=='string'||b.note.length>4000||(!b.note.trim()&&!b.files?.length)||!Array.isArray(b.files)||b.files.length>4)fail(400,'INVALID_INPUT');return tx(async c=>{const delegation=b.kind==='finding'?await reviewDelegation(c,true):null;const v=await access(c,u,id,true);if(u.role==='technician'&&!['assigned','in_progress'].includes(v.status))fail(409,'INVALID_STATE');const [f]=await query(c,'INSERT INTO findings(vehicle_id,author_id,note,kind) VALUES($1,$2,$3,$4) RETURNING *',[id,u.id,b.note,b.kind]);for(const file of b.files){if(!required(file.name,128)||!/^image\/(jpeg|png|webp)$|^audio\/(webm|ogg|mpeg|mp4|wav|x-m4a|aac)(;.*)?$/.test(file.mime)||!required(file.data,3_500_000)||!/^data:[^;]+(?:;[^;,]+)*;base64,[A-Za-z0-9+/=]+$/.test(file.data))fail(400,'INVALID_FILE');await query(c,'INSERT INTO attachments(finding_id,mime,filename,data) VALUES($1,$2,$3,$4)',[f.id,file.mime,file.name,file.data]);}if(b.kind==='finding')await findingNotice(c,u,v,'finding',b.note.slice(0,500)||v.order_number,delegation);else await event(c,u,v,b.kind,b.note.slice(0,500),['support','leader','manager']);return f})}
// Deactivation is intentionally non-destructive: retain employees, history,
 // completed scope and assignment records, revoke access and release live work.
async function withdrawEmployeeWork(c,u,e){
 const affected=await query(c,`SELECT v.* FROM vehicles v WHERE v.status IN ('received','workshop','assigned','in_progress','leader_review','quality','washing','ready')
 AND (EXISTS(SELECT 1 FROM assignments a WHERE a.vehicle_id=v.id AND a.employee_id=$1 AND a.withdrawn_at IS NULL)
 OR EXISTS(SELECT 1 FROM work_items w WHERE w.vehicle_id=v.id AND w.assignee_id=$1 AND w.completed_at IS NULL)) ORDER BY v.id FOR UPDATE`,[e.id]);
 for(const v of affected){
  await query(c,'UPDATE assignments SET withdrawn_at=now() WHERE vehicle_id=$1 AND employee_id=$2 AND withdrawn_at IS NULL',[v.id,e.id]);
  await query(c,'UPDATE work_items SET assignee_id=NULL WHERE vehicle_id=$1 AND assignee_id=$2 AND completed_at IS NULL',[v.id,e.id]);
  const [remaining]=await query(c,"SELECT count(*)::int AS n FROM assignments a JOIN employees e ON a.employee_id=e.id WHERE a.vehicle_id=$1 AND a.withdrawn_at IS NULL AND e.active AND e.role='technician'",[v.id]);
  const next=['assigned','in_progress'].includes(v.status)&&!remaining.n?'workshop':v.status;
  await query(c,"UPDATE vehicles SET status=$2,categories=COALESCE((SELECT array_agg(DISTINCT category) FROM assignments WHERE vehicle_id=$1 AND withdrawn_at IS NULL),'{}'::text[]),updated_at=now() WHERE id=$1",[v.id,next]);
  await event(c,u,v,'employee_assignment_withdrawn',e.name+' · '+e.employee_no,['manager','leader','supervisor']);
 }
 return affected.length;
}
async function manageEmployee(u,id,b,operation){
 allow(u,'admin');
 return tx(async c=>{
  // Serialize employee-management operations, including simultaneous attempts
  // to remove or demote each other's admin accounts.
  await query(c,"SELECT pg_advisory_xact_lock(731815)");
  const [actor]=await query(c,"SELECT id FROM employees WHERE id=$1 AND role='admin' AND active",[u.id]);if(!actor)fail(403,'FORBIDDEN');
  const [e]=await query(c,'SELECT '+publicFields+' FROM employees WHERE id=$1 FOR UPDATE',[id]);if(!e)fail(404,'NOT_FOUND');
  if(operation==='profile'){
   if(!required(b.employee_no,32)||!required(b.name,120)||!roles.includes(b.role)||!brands.includes(b.brand))fail(400,'INVALID_INPUT');
   if(id===u.id&&b.role!==e.role)fail(403,'SELF_ADMIN_PROTECTED');
   const [updated]=await query(c,'UPDATE employees SET employee_no=$2,name=$3,role=$4,brand=$5 WHERE id=$1 RETURNING '+publicFields,[id,b.employee_no.trim(),b.name.trim(),b.role,b.brand]);
   if(e.role==='technician'&&b.role!=='technician')await withdrawEmployeeWork(c,u,e);
   if(e.role==='leader'&&b.role!=='leader')await query(c,'UPDATE workshop_review_delegation SET delegate_id=NULL,expires_at=NULL,updated_at=now() WHERE delegate_id=$1',[id]);
   if(e.role==='manager'&&b.role!=='manager')await query(c,'UPDATE workshop_review_delegation SET delegate_id=NULL,expires_at=NULL,updated_at=now() WHERE delegated_by=$1',[id]);
   if(id!==u.id&&(e.role!==b.role||e.employee_no!==b.employee_no.trim()||e.brand!==b.brand))await query(c,'UPDATE sessions SET expires_at=now() WHERE employee_id=$1',[id]);
   return updated;
  }
  if(operation==='deactivate'){
   if(id===u.id)fail(403,'SELF_ADMIN_PROTECTED');
   if(!e.active)return {ok:true};
   await query(c,'UPDATE employees SET active=false WHERE id=$1',[id]);
   await query(c,'UPDATE sessions SET expires_at=now() WHERE employee_id=$1',[id]);
   await query(c,'UPDATE workshop_review_delegation SET delegate_id=NULL,expires_at=NULL,updated_at=now() WHERE delegate_id=$1 OR delegated_by=$1',[id]);
   const affected=e.role==='technician'?await withdrawEmployeeWork(c,u,e):0;
   return {ok:true,affected};
  }
  if(operation==='restore'){
   // Expired sessions stay expired, and former assignments remain withdrawn.
   await query(c,'UPDATE employees SET active=true WHERE id=$1',[id]);
   return {ok:true};
  }
  fail(400,'INVALID_INPUT');
 });
}
async function route(req){
 const url=new URL(req.url),path=url.pathname.replace(/\/$/,'')||'/', method=req.method;
 if(method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(path==='/'||path==='/health'){await query(pool,'SELECT 1');return respond({ok:true})}
 if(path==='/login'&&method==='POST')return respond(await login(req));
 const u=await auth(req);
 if(path==='/me')return respond(u);
 if(path==='/push/key'&&method==='GET')return respond({publicKey:vapidPublic()});
 if(path==='/push/subscribe'&&method==='POST'){
  const b=await body(req);if(!validSubscription(b.subscription))fail(400,'INVALID_INPUT');if(!vapidPublic())fail(503,'PUSH_UNAVAILABLE');
  const s=b.subscription,token=sha(req.headers.get('authorization').replace(/^Bearer /,''));
  await query(pool,`INSERT INTO push_subscriptions(endpoint,employee_id,session_hash,p256dh,auth,lang) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint) DO UPDATE SET employee_id=EXCLUDED.employee_id,session_hash=EXCLUDED.session_hash,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,lang=EXCLUDED.lang,updated_at=now()`,[s.endpoint,u.id,token,s.keys.p256dh,s.keys.auth,b.lang==='ar'?'ar':'en']);
  return respond({ok:true});
 }
 if(path==='/push/test'&&method==='POST'){
  if(!u.notifications)fail(403,'FORBIDDEN');const b=await body(req);const [sub]=await query(pool,'SELECT * FROM push_subscriptions WHERE endpoint=$1 AND employee_id=$2 AND session_hash=$3',[b.endpoint,u.id,sha(req.headers.get('authorization').replace(/^Bearer /,''))]);
  if(!sub)fail(404,'NOT_FOUND');const status=await sendPush(sub,{title:'WorkshopApp',body:sub.lang==='ar'?'إشعار تجريبي':'Test notification'});if(status<200||status>=300)fail(503,'PUSH_UNAVAILABLE');return respond({ok:true});
 }

 if(path==='/logout'&&method==='POST'){await query(pool,'UPDATE sessions SET expires_at=now() WHERE token_hash=$1',[sha(req.headers.get('authorization').slice(7))]);return respond({ok:true})}
 if(path==='/preferences'&&method==='PATCH'){allow(u,'admin');const settings=notificationSettings(await body(req));await query(pool,'UPDATE employees SET notifications=$2,preferences=$3 WHERE id=$1',[u.id,settings.notifications,JSON.stringify(settings.preferences)]);return respond({ok:true})}
 const notificationTarget=path.match(/^\/employees\/([0-9a-f-]+)\/notifications$/);
 if(notificationTarget&&method==='PATCH'){allow(u,'admin');const settings=notificationSettings(await body(req));const [employee]=await query(pool,'UPDATE employees SET notifications=$2,preferences=$3 WHERE id=$1 RETURNING '+publicFields,[notificationTarget[1],settings.notifications,JSON.stringify(settings.preferences)]);if(!employee)fail(404,'NOT_FOUND');return respond(employee)}
 if(path==='/employees'&&method==='GET'){allow(u,'admin','leader','supervisor','manager');return respond(await query(pool,'SELECT '+publicFields+' FROM employees'+(u.role==='admin'?'':" WHERE role='technician' AND active")+' ORDER BY name'))}
 if(path==='/employees'&&method==='POST'){allow(u,'admin');const b=await body(req);if(!required(b.employee_no,32)||!required(b.name,120)||!roles.includes(b.role)||!brands.includes(b.brand)||!/^\d{4,12}$/.test(b.pin||''))fail(400,'INVALID_INPUT');const settings=notificationSettings(b,true);const [e]=await query(pool,'INSERT INTO employees(employee_no,name,role,brand,pin_hash,notifications,preferences) VALUES($1,$2,$3,$4,crypt($5,gen_salt(\'bf\',12)),$6,$7) RETURNING '+publicFields,[b.employee_no,b.name,b.role,b.brand,b.pin,settings.notifications,JSON.stringify(settings.preferences)]);return respond(e,201)}
 const employeeManagement=path.match(/^\/employees\/([0-9a-f-]+)\/(profile|deactivate|restore)$/);
 if(employeeManagement&&((employeeManagement[2]==='profile'&&method==='PATCH')||(['deactivate','restore'].includes(employeeManagement[2])&&method==='POST')))return respond(await manageEmployee(u,employeeManagement[1],employeeManagement[2]==='profile'?await body(req):{},employeeManagement[2]));
 let m=path.match(/^\/employees\/([0-9a-f-]+)$/);if(m&&method==='PATCH'){allow(u,'admin');const b=await body(req);if(!/^\d{4,12}$/.test(b.pin||''))fail(400,'INVALID_INPUT');await tx(async c=>{await query(c,"UPDATE employees SET pin_hash=crypt($2,gen_salt('bf',12)),failed_attempts=0,locked_until=NULL WHERE id=$1",[m[1],b.pin]);await query(c,'UPDATE sessions SET expires_at=now() WHERE employee_id=$1',[m[1]]);await query(c,'UPDATE login_limits SET attempts=0 WHERE key=$1',[sha('login:'+((await query(c,'SELECT employee_no FROM employees WHERE id=$1',[m[1]]))[0]?.employee_no||'').toLowerCase())])});return respond({ok:true})}
 if(path==='/review-queue'&&method==='GET')return respond(await reviewQueue(u));
 if(path==='/review-delegation'&&method==='GET'){allow(u,'manager');return respond({delegation:await reviewDelegation(pool),leaders:await query(pool,"SELECT id,name,brand FROM employees WHERE active AND role='leader' ORDER BY name")})}
 if(path==='/review-delegation'&&method==='POST')return respond(await setReviewDelegation(u,await body(req)));
 let reviewMatch=path.match(/^\/findings\/([0-9a-f-]+)\/review$/);
 if(reviewMatch&&method==='POST')return respond(await markFindingReviewed(u,reviewMatch[1]));
 if(path==='/vehicles'&&method==='GET')return respond(await listVehicles(u));
 if(path==='/vehicles'&&method==='POST')return respond(await createVehicle(u,await body(req)),201);
 m=path.match(/^\/vehicles\/([0-9a-f-]+)(?:\/(action|check|findings|stage-override))?$/);
 if(m){const [_,id,action]=m;if(method==='GET'&&!action)return respond(await detail(u,id));if(method==='POST'&&action==='action')return respond(await changeVehicle(u,id,await body(req)));if(method==='POST'&&action==='stage-override')return respond(await overrideStages(u,id,await body(req)));if(method==='POST'&&action==='check')return respond(await checkTask(u,id,await body(req)));if(method==='POST'&&action==='findings')return respond(await finding(u,id,await body(req)))}
 m=path.match(/^\/findings\/([0-9a-f-]+)\/accept$/);if(m&&method==='POST'){allow(u,'support');return respond(await tx(async c=>{const [f]=await query(c,"UPDATE findings SET status='accepted' WHERE id=$1 AND kind='support' AND status='open' RETURNING *",[m[1]]);if(!f)fail(404,'NOT_FOUND');const v=await access(c,u,f.vehicle_id,true);await event(c,u,v,'support_accepted','',['leader','manager']);return f}))}
 m=path.match(/^\/vehicle-images\/([0-9a-f-]+)$/);if(m&&method==='GET'){const [f]=await query(pool,'SELECT * FROM vehicle_images WHERE id=$1',[m[1]]);if(!f)fail(404,'NOT_FOUND');await access(pool,u,f.vehicle_id,false,true);return respond({data:f.data,mime:f.mime,filename:f.filename})}
 m=path.match(/^\/attachments\/([0-9a-f-]+)$/);if(m&&method==='GET'){if(u.role==='quality')fail(403,'FORBIDDEN');const [f]=await query(pool,'SELECT a.*,f.vehicle_id FROM attachments a JOIN findings f ON f.id=a.finding_id WHERE a.id=$1',[m[1]]);if(!f)fail(404,'NOT_FOUND');await access(pool,u,f.vehicle_id);return respond({data:f.data,mime:f.mime,filename:f.filename})}
 if(path==='/notifications'&&method==='GET')return respond(await query(pool,"SELECT * FROM notifications WHERE employee_id=$1"+(u.role==='quality'?" AND event NOT IN ('finding','finding_reviewed','support','support_accepted')":"")+" ORDER BY created_at DESC LIMIT 200",[u.id]));
 if(path==='/notifications/read'&&method==='POST'){await query(pool,'UPDATE notifications SET read_at=now() WHERE employee_id=$1 AND read_at IS NULL',[u.id]);return respond({ok:true})}
 if(path==='/appointments'&&method==='GET')return respond(await query(pool,"SELECT day::text,brand,count FROM appointments WHERE day BETWEEN (now() AT TIME ZONE 'Asia/Amman')::date AND (now() AT TIME ZONE 'Asia/Amman')::date+1 ORDER BY day,brand"));
 if(path==='/appointments'&&method==='POST'){
  allow(u,...appointmentEditors);const b=await body(req);const day=appointmentDate(b.day);
  if(!day||!validAppointmentCounts(b.counts,brands))fail(400,'INVALID_INPUT');
  await tx(async c=>{
   for(const k of brands)await query(c,"INSERT INTO appointments(day,brand,count,updated_by) VALUES($1::date,$2,$3,$4::uuid) ON CONFLICT(day,brand) DO UPDATE SET count=EXCLUDED.count,updated_by=EXCLUDED.updated_by,updated_at=now()",[day,k,b.counts[k],u.id]);
   await query(c,"INSERT INTO notifications(employee_id,event,detail) SELECT id,'appointments_published',$2::text FROM employees WHERE active AND notifications AND id<>$1::uuid AND COALESCE((preferences->>'appointments_published')::boolean,true)",[u.id,day]);
  });return respond({ok:true,day})
 }
 fail(404,'NOT_FOUND');
}
export default {async fetch(req){try{return await route(req)}catch(e){if(e.code==='23505')return respond({error:'DUPLICATE'},409);if(e.code==='22P02'||e.code==='23514')return respond({error:'INVALID_INPUT'},400);if(!e.status)console.error('workshop_api_failure',{method:req.method,code:e.code||'unknown'});return respond({error:e.status?e.message:'SERVER_ERROR'},e.status||500)}}};
