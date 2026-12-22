import test from 'node:test';
import assert from 'node:assert/strict';
// Vite's import.meta.env is not available in plain Node; parse input logic is exported from the module.
test('schema contains operational entities and order validation',async()=>{const {readFile}=await import('node:fs/promises');const s=await readFile(new URL('../db/schema.sql',import.meta.url),'utf8');for(const t of ['employees','sessions','vehicles','assignments','work_items','findings','attachments','vehicle_events','notifications','appointments'])assert.match(s,new RegExp('CREATE TABLE IF NOT EXISTS '+t));assert.match(s,/SO\[0-9\]\{6\}/)});
test('bilingual dictionary covers all English UI keys',async()=>{const {en,ar}=await import('../src/i18n.js');assert.deepEqual(Object.keys(en).filter(k=>!(k in ar)),[])});

import {parseOrder,mergeOrder} from '../src/order-parser.js';
test('multi-column service order extracts six fields and five work items',()=>{
 const sample=`Service Order
Order No. $0123456
Make Model Description Mileage Service Advisor
Audi Q72.0 51,139 Employee
License No. VIN Initial Registration Sales Advisor
11-1234 WAUZZZ4M9ND000001 16/04/23
Engine Code Labor Type Engine No. Model Code
No. Description Qty. UoM
10000 Check brake pads -
20000 Check fuel tank -
30000 Check parking aid -
40000 Winter campaign - Electrical -
50000 Winter campaign - mechanical -
Payment Terms Cash on delivery`;
 const data=parseOrder(sample);assert.deepEqual(data,{order_number:'SO123456',make:'Audi',model:'Q7 2.0',mileage:'51139',license:'11-1234',vin:'WAUZZZ4M9ND000001',scope:['Check brake pads','Check fuel tank','Check parking aid','Winter campaign - Electrical','Winter campaign - mechanical']});
});
test('unknown fields remain blank and secondary pass preserves valid values',()=>{
 const a=parseOrder('Order No. SO345678\nVIN: WVWZZZAAZAA123456');
 assert.equal(a.make,'Volkswagen');assert.equal(a.mileage,'');assert.equal(a.model,'');
 const b=parseOrder('Mileage: 12,500\nLicense No: 25-12345\nModel: Golf');
 const v=mergeOrder(a,b);assert.equal(v.order_number,'SO345678');assert.equal(v.mileage,'12500');assert.equal(v.license,'25-12345');assert.equal(v.model,'Golf');
});
test('PIN and session policy is consistent across frontend and backend',async()=>{
 const {readFile}=await import('node:fs/promises'); const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(server,/\\d\{4,12\}/);assert.doesNotMatch(server,/\\d\{6,12\}/);assert.match(ui,/minLength="4"/);assert.match(server,/'infinity'::timestamptz/);assert.match(ui,/saveSession\(d.token\)/);
});

test('notification settings are scoped to admins and employee creation persists them',async()=>{
 const {readFile}=await import('node:fs/promises');const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.match(server,/notificationTarget&&method==='PATCH'\)\{allow\(u,'admin'\)/);
 assert.match(server,/path==='\/preferences'&&method==='PATCH'\)\{allow\(u,'admin'\)/);
 assert.match(server,/pin_hash,notifications,preferences/);
 assert.doesNotMatch(ui.slice(ui.indexOf('function Profile('),ui.indexOf('const defaults=')),/NotificationControls|<Toggle/);
});

import {scopeRowsFromText,scopeRowsFromWords,combineScopeRows} from '../src/scope-parser.js';
test('scope parser excludes Model Description and preserves numbered task order',()=>{
 const text='Make Model Description Mileage\nAudi A6 50000\nDescription\n10000 Replace brake pads\n20000 Check noise\n30000 Check electrical system\nPayment Terms\n40000 Must not be included';
 assert.deepEqual(combineScopeRows(scopeRowsFromText(text)),['Replace brake pads','Check noise','Check electrical system']);
 assert.equal(scopeRowsFromText('Model Description\n10000 Audi A6').size,0);
});
test('scope parser handles OCR reading the numbers and descriptions as separate columns',()=>{
 const text='No. Description Qty. UoM\n10000\n2OOOO\n30000\nCheck brakes\nReplace wipers\nCheck AC\nPayment Terms';
 assert.deepEqual(combineScopeRows(scopeRowsFromText(text)),['Check brakes','Replace wipers','Check AC']);
});
test('spatial OCR pairs adjacent descriptions with row numbers even if word blocks are out of order',()=>{
 const w=(text,x,y,width=55,height=14)=>({text,x,y,w:width,h:height,confidence:93});
 const words=[w('Model',140,50),w('Description',210,50,90),w('No.',80,100,22),w('Description',260,100,90),w('Qty.',530,100,35),w('Replace',260,150),w('wipers',325,150),w('Check',260,125),w('brakes',320,125),w('10000',80,125),w('20000',80,150),w('Payment',70,190),w('scan-noise',920,125)];
 const {rows}=scopeRowsFromWords(words,1000,600);
 assert.deepEqual(combineScopeRows(rows),['Check brakes','Replace wipers']);
});

import {cleanScope} from '../src/scope-parser.js';
test('scope cleaning strips bleed-through glyphs without removing internal hyphens or A/C',()=>{
 assert.equal(cleanScope('Check A/C doesnt cool - ~'),'Check A/C doesnt cool');
 assert.equal(cleanScope('Check A/C doesnt cool=~ do ee t= FEE E'),'Check A/C doesnt cool');
 assert.equal(cleanScope('Winter campaign - Electrical -'),'Winter campaign - Electrical');
});
test('scope fallback identifies numbered rows when Description is unreadable',()=>{
 const w=(text,x,y,width=45,height=14)=>({text,x,y,w:width,h:height,confidence:92});
 const words=[w('No.',210,785,28),w('ee',438,785,90),w('Qty.',684,785,34),w('10000',210,829),w('Check',437,829,52),w('A/C',494,829,25),w('doesnt',526,829,54),w('cool',588,829,32),w('-~',640,829,12),w('Payment',129,876,70),w('Terms',206,876),w('noise',790,829)];
 assert.deepEqual(combineScopeRows(scopeRowsFromWords(words,1080,1440).rows),['Check A/C doesnt cool']);
});

test('notification INSERT explicitly types parameters shared by SELECT and UUID filters',async()=>{
 const {readFile}=await import('node:fs/promises'); const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8');
 assert.match(server,/SELECT e\.id,\$1::uuid,\$2::text,\$3::text/);
 assert.match(server,/vehicle_id=\$1::uuid/);
 assert.match(server,/e\.preferences->>\(\$2::text\)/);
});

import {canEditAppointments,appointmentDate,ammanDay,validAppointmentCounts} from '../src/appointment-policy.js';
test('appointments can be edited only by main admin and workshop manager',()=>{
 assert.deepEqual(['admin','manager','supervisor','advisor','leader','technician','quality','support','washing'].filter(canEditAppointments),['admin','manager']);
});
test('appointment dates use Amman calendar and only today/tomorrow are valid',()=>{
 const now=new Date('2026-12-31T22:10:00Z');
 assert.equal(ammanDay(0,now),'2027-01-01');
 assert.equal(appointmentDate('2027-01-01',now),'2027-01-01');
 assert.equal(appointmentDate('2027-01-02',now),'2027-01-02');
 assert.equal(appointmentDate('2026-12-31',now),null);
 assert.equal(appointmentDate('2027-01-03',now),null);
 assert.equal(appointmentDate(undefined,now),'2027-01-02');
});
test('appointment counts are validated without accepting empty or fractional fields',()=>{
 const keys=['Audi','Volkswagen','Skoda','Other'],good={Audi:3,Volkswagen:0,Skoda:8,Other:1};
 assert.equal(validAppointmentCounts(good,keys),true);
 for(const x of ['',-1,1.2,1001])assert.equal(validAppointmentCounts({...good,Audi:x},keys),false);
});

import {cardGeometry,columnScope,plateFromCrop} from '../src/card-geometry.js';
test('slanted job card uses independent columns and keeps precisely the printed task order',()=>{
 const w=(text,x,y,width=45,height=14)=>({text,x,y,w:width,h:height,confidence:95});
 const words=[w('License',150,615,53),w('VIN',313,608,25),w('Engine',151,656),w('Labor',314,647),w('No.',248,711,20),w('Description',448,699,79),w('Qty.',658,687,27),w('40000',250,748,42),w('20000',251,768,42),w('Payment',179,813,80)];
 const g=cardGeometry(words,1080,1440);
 assert.ok(g.table.slope<-.035&&g.table.slope>-.08);
 assert.ok(g.table.num.left<250&&g.table.num.right>292);
 assert.ok(g.table.description.left<448&&g.table.description.right>675);
 assert.ok(g.plate.left<150&&g.plate.right<313);
 assert.deepEqual(columnScope('10000\n20000','Inspection service -\nCheck noise when turning fully -',cleanScope),['Inspection service','Check noise when turning fully']);
 assert.equal(columnScope('10000\n20000','Merged tasks',cleanScope),null);
 assert.equal(plateFromCrop('11 - 1993\n'),'11-1993');
 assert.equal(plateFromCrop('11-1993\n22-1234'),'');
});
test('alternate OCR passes are never combined into extra work items',()=>{
 assert.deepEqual(combineScopeRows(new Map([[10000,'Inspection service'],[20000,'Check noise']]),new Map([[40000,'Inspection service']])),['Inspection service','Check noise']);
});

import {estimateTextAngle,rotatedBounds} from '../src/deskew.js';
import {selectReading} from '../src/scan-quality.js';
test('text-baseline detector deskews tilted synthetic document without cropping the page',()=>{
 const width=560,height=780;
 for(const angle of [-18,-10,0,10,18]){
  const pixels=new Uint8Array(width*height).fill(234),slope=Math.tan(angle*Math.PI/180);
  for(let row=150;row<620;row+=25)for(let x=65;x<width-65;x++)if(x%15<9){
   const y=Math.round(row+slope*(x-width/2));
   for(let dy=0;dy<6;dy++)pixels[(y+dy)*width+x]=40;
  }
  const result=estimateTextAngle(pixels,width,height);
  assert.ok(result.reliable);
  assert.ok(Math.abs(result.angle-angle)<.7,JSON.stringify(result));
  const bounds=rotatedBounds(width,height,-angle);
  assert.ok(bounds.width>=width&&bounds.height>=height);
 }
 assert.equal(estimateTextAngle(new Uint8Array(width*height).fill(235),width,height).reliable,false);
});
test('conflicting valid OCR values are flagged; matching targeted reads outweigh noisy page text',()=>{
 const readings=[{value:'44-1234',confidence:75},{value:'11-1234',confidence:88,targeted:true}];
 assert.deepEqual(selectReading(readings),{value:'11-1234',review:true});
 assert.deepEqual(selectReading([...readings,{value:'11-1234',confidence:91,targeted:true}]),{value:'11-1234',review:false});
 assert.equal(selectReading([{value:'11-1234',confidence:44,targeted:true}]).review,true);
 assert.equal(selectReading([]).review,true);
});

import {additionalWorkRecipients} from '../src/review-policy.js';
test('additional work reaches manager and original advisor immediately even with delegation',()=>{
 const employees=[
  {id:'manager',role:'manager',active:true},{id:'leader1',role:'leader',active:true},{id:'leader2',role:'leader',active:true},
  {id:'sa1',role:'advisor',active:true},{id:'sa2',role:'advisor',active:true},{id:'tech',role:'technician',active:true},{id:'inactive',role:'manager',active:false}
 ];
 assert.deepEqual(additionalWorkRecipients(employees,'sa1',null,'tech'),['manager','sa1']);
 assert.deepEqual(additionalWorkRecipients(employees,'sa1',{delegate_id:'leader1'},'tech'),['manager','leader1','sa1']);
});
test('no additional work review action; attachment submission awaits committed response',async()=>{
 const {readFile}=await import('node:fs/promises');
 const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 assert.ok(server.includes("await targetedNotice(c,v,kind,note,[v.advisor_id,delegation?.delegate_id],true,u.id)"));
 assert.ok(!server.includes('UPDATE findings SET reviewed_at='));
 assert.ok(!ui.includes("t('markReviewed')")&&!ui.includes("t('pendingReview')"));
 assert.ok(ui.includes("await api('/vehicles/'+v.id+'/findings','POST',{kind:finding,note,files})"));
});

import {canOverrideStages,workflowStages,stageIndex,stageSelection,canTargetStage,requiresAssignment,reopenAssignments} from '../src/stage-policy.js';
test('manual stage correction is restricted to admin and manager and keeps an ordered workflow',()=>{
 assert.deepEqual(['admin','manager','leader','supervisor','technician','advisor','quality','washing','support'].filter(canOverrideStages),['admin','manager']);
 assert.equal(stageIndex('received'),-1);
 assert.equal(stageSelection('received',false,3,true),'quality');
 assert.equal(stageSelection('delivered',false,3,false),'in_progress');
 assert.equal(stageSelection('workshop',false,0,false),'received');
 assert.equal(canTargetStage('archived',false),false);
 assert.equal(canTargetStage('washing',true),false);
 assert.equal(workflowStages(true).find(s=>s.key==='stageQualityPassed').status,'ready');
 assert.equal(workflowStages(true).some(s=>s.key==='stageWashingDone'),false);
 assert.equal(requiresAssignment('assigned'),true);
 assert.equal(requiresAssignment('in_progress'),true);
 assert.equal(reopenAssignments('quality','in_progress',false),true);
 assert.equal(reopenAssignments('in_progress','quality',false),false);
 assert.equal(reopenAssignments('delivered','quality',false),false);
});
test('manual correction is audited with a reason and does not fabricate scope completion',async()=>{
 const {readFile}=await import('node:fs/promises');
 const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 const block=server.slice(server.indexOf('async function overrideStages'),server.indexOf('async function checkTask'));
 assert.match(block,/if\(!canOverrideStages\(u.role\)\)fail\(403/);
 assert.match(block,/STAGE_CHANGED/);
 assert.match(block,/stage_override.*from:v.status,to:b.status,reason:b.reason.trim\(\)/);
 assert.doesNotMatch(block,/UPDATE work_items/);
 assert.match(ui,/canOverrideStages\(user.role\)&&<StageOverride/);
 assert.match(ui,/user.role==='admin'&&page==='home'\?<Admin/);
});
test('employee administration is admin-only and preserves historical records',async()=>{
 const {readFile}=await import('node:fs/promises');
 const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 const block=server.slice(server.indexOf('async function manageEmployee'),server.indexOf('async function route'));
 assert.match(block,/allow\(u,'admin'\)/);
 assert.match(block,/role='admin' AND active/);
 assert.match(block,/SELF_ADMIN_PROTECTED/);
 assert.match(block,/SET active=false/);
 assert.match(block,/UPDATE sessions SET expires_at=now\(\)/);
 assert.match(block,/SET active=true/);
 assert.doesNotMatch(block,/DELETE FROM employees/);
 assert.match(server,/SET withdrawn_at=now\(\)/);
 assert.match(server,/assignee_id=NULL WHERE vehicle_id=\$1 AND assignee_id=\$2 AND completed_at IS NULL/);
 assert.match(ui,/t\('editEmployee'\)/);
 assert.match(ui,/t\('removeEmployee'\)/);
 assert.match(ui,/t\('restoreEmployee'\)/);
});
test('QC choices follow waiting flag, findings are private to non-QC, and state colors are complete',async()=>{
 const {readFile}=await import('node:fs/promises');
 const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8'),ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8'),css=await readFile(new URL('../src/style.css',import.meta.url),'utf8');
 assert.match(ui,/ab\(v.waiting\?'release':'sendToWash','release',\{note,expected_waiting:v.waiting\}\)/);
 assert.match(server,/expected_waiting!==v.waiting/);
 assert.match(server,/if\(v.waiting\)result='ready'/);
 assert.match(server,/u.role==='quality'\?\[\]:query\(pool,/);
 assert.match(server,/additional_work_count/);
 assert.match(server,/if\(u.role==='quality'\)fail\(403,'FORBIDDEN'\);const \[f\]=await query\(pool,'SELECT a\.\*/);
 assert.match(ui,/aria-expanded=\{open\}/);
 assert.match(ui,/Accordion key=\{kind\}/);
 assert.match(ui,/Accordion key=\{e.id\}/);
 for(const status of ['received','workshop','assigned','in_progress','quality','washing','ready','delivered','additional-work'])assert.ok(css.includes('.status.'+status),status);
});

test('workshop managers can report additional work throughout the active workflow',async()=>{
 const {canAddAdditionalWork}=await import('../src/review-policy.js');
 const {readFile}=await import('node:fs/promises');
 const ui=await readFile(new URL('../src/main.jsx',import.meta.url),'utf8');
 const server=await readFile(new URL('../server/index.mjs',import.meta.url),'utf8');
 for(const stage of ['received','workshop','assigned','in_progress','quality','washing','ready'])assert.equal(canAddAdditionalWork('manager',stage),true);
 for(const stage of ['delivered','archived'])assert.equal(canAddAdditionalWork('manager',stage),false);
 for(const role of ['advisor','leader','supervisor','quality','support','washing','admin'])assert.equal(canAddAdditionalWork(role,'in_progress'),false);
 assert.equal(canAddAdditionalWork('technician','assigned'),true);
 assert.equal(canAddAdditionalWork('technician','in_progress'),true);
 assert.equal(canAddAdditionalWork('technician','ready'),false);
 assert.match(ui,/canAddAdditionalWork\(user.role,status\)&&!finding/);
 assert.match(ui,/Fn\('finding'\)/);
 assert.match(ui,/await api\('\/vehicles\/'\+v.id\+'\/findings','POST',\{kind:finding,note,files\}\)/);
 const endpoint=server.slice(server.indexOf('async function finding(u,id,b)'),server.indexOf('// Deactivation'));
 assert.match(endpoint,/allow\(u,'technician','leader','supervisor','manager','support'\)/);
 assert.match(endpoint,/await findingNotice\(c,u,v,'finding'/);
});

test('Audi A6 OCR confusion corrected only at Audi model prefix',async()=>{
 const {parseOrder,normalizeModel}=await import('../src/order-parser.js');
 assert.equal(normalizeModel('AB 1.8TFSI 140 (190) KW (HP)','Audi'),'A6 1.8TFSI 140 (190) KW (HP)');
 assert.equal(normalizeModel('AB 1.8TFSI','Other'),'AB 1.8TFSI');
 assert.equal(normalizeModel('Q5 AB','Audi'),'Q5 AB');
 assert.equal(parseOrder('Make Model Description Mileage\nAudi AB 1.8TFSI 140 (190) KW (HP) 58,986').model,'A6 1.8TFSI 140 (190) KW (HP)');
});
test('web push subscription validation, encryption and VAPID signature',async()=>{
 const {validSubscription,validPushEndpoint,encryptPush,authorization,vapidPublic}=await import('../server/push.mjs');
 const {createECDH,randomBytes,createHmac,createDecipheriv,createPublicKey,verify}=await import('node:crypto');
 const user=createECDH('prime256v1');user.generateKeys();
 const auth=randomBytes(16),endpoint='https://web.push.apple.com/test';
 const sub={endpoint,p256dh:user.getPublicKey().toString('base64url'),auth:auth.toString('base64url')};
 assert.ok(validSubscription({endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}}));
 assert.equal(validPushEndpoint('https://web.push.apple.com.evil.com/test'),false);
 assert.equal(validPushEndpoint('https://127.0.0.1/test'),false);
 const payload={title:'WorkshopApp',body:'Test'},encoded=encryptPush(sub,payload);
 const salt=encoded.subarray(0,16),pub=encoded.subarray(21,86),ciphertext=encoded.subarray(86);
 const h=(key,message)=>createHmac('sha256',key).update(message).digest(),x=(key,info,n)=>h(key,Buffer.concat([Buffer.from(info),Buffer.from([1])])).subarray(0,n);
 const ikm=x(h(auth,user.computeSecret(pub)),Buffer.concat([Buffer.from('WebPush: info\0'),user.getPublicKey(),pub]),32),prk=h(salt,ikm);
 const decipher=createDecipheriv('aes-128-gcm',x(prk,'Content-Encoding: aes128gcm\0',16),x(prk,'Content-Encoding: nonce\0',12));decipher.setAuthTag(ciphertext.subarray(-16));
 const plain=Buffer.concat([decipher.update(ciphertext.subarray(0,-16)),decipher.final()]);assert.equal(plain.at(-1),2);assert.deepEqual(JSON.parse(plain.subarray(0,-1)),payload);
 const e=createECDH('prime256v1');e.generateKeys();const privateKey=e.getPrivateKey().toString('base64url');
 const header=authorization(endpoint,privateKey),jwt=header.match(/t=([^,]+)/)[1],parts=jwt.split('.'),p=Buffer.from(vapidPublic(privateKey),'base64url');
 const key=createPublicKey({key:{kty:'EC',crv:'P-256',x:p.subarray(1,33).toString('base64url'),y:p.subarray(33).toString('base64url')},format:'jwk'});
 assert.ok(verify('sha256',Buffer.from(parts.slice(0,2).join('.')),{key,dsaEncoding:'ieee-p1363'},Buffer.from(parts[2],'base64url')));
});

test('each scope item is assigned exactly once, with multiple technicians supported',async()=>{
 const {scopeAssignments}=await import('../src/scope-assignment-policy.js');
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 const work=[{id:'a'},{id:'b'},{id:'c'}];
 const rows=[{id:'a',employee_id:a},{id:'b',employee_id:b},{id:'c',employee_id:a}];
 assert.deepEqual(scopeAssignments(work,rows),rows);
 assert.equal(scopeAssignments(work,rows.slice(0,2)),null);
 assert.equal(scopeAssignments(work,[rows[0],rows[0],rows[2]]),null);
 assert.equal(scopeAssignments(work,[rows[0],rows[1],{id:'foreign',employee_id:a}]),null);
 assert.equal(scopeAssignments(work,[rows[0],rows[1],{id:'c',employee_id:''}]),null);
 assert.equal(workflowStages().some(s=>s.status==='leader_review'),false);
});
