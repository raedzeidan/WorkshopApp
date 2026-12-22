import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanupSelection} from '../src/cleanup-policy.js';
import {cleanScanAgreement} from '../src/scan-quality.js';
const now=new Date('2026-12-21T22:00:00Z'); // Dec 22 in Amman
test('cleanup date validated, cutoff cannot be future, all requires explicit mode',()=>{
 assert.deepEqual(cleanupSelection({mode:'all',before:null},now),{mode:'all',before:null});
 assert.deepEqual(cleanupSelection({mode:'before',before:'2026-12-22'},now),{mode:'before',before:'2026-12-22'});
 for(const selection of [{},{mode:'all',before:'2026-12-20'},{mode:'before',before:'2026-12-23'},{mode:'before',before:'2026-02-31'},{mode:'before',before:'2026-12-2'},{mode:'before',before:'2026-12-22;DELETE'}])assert.equal(cleanupSelection(selection,now),null);
});
test('cleanup routes require admin, matching preview count, date boundary, and transactional vehicle-only deletion',()=>{
 const server=readFileSync(new URL('../server/index.mjs',import.meta.url),'utf8');
 const cleanup=server.slice(server.indexOf('async function cleanupVehicles'),server.indexOf('async function listVehicles'));
 assert.match(cleanup,/allow\(u,'admin'\)/);
 assert.match(cleanup,/created_at < .*Asia\/Amman/);
 assert.match(cleanup,/b.confirm!==true/);
 assert.match(cleanup,/rows.length!==b.expected_count/);
 assert.match(cleanup,/return tx\(async c=>/);
 for(const table of ['notifications','vehicle_events','vehicle_images','work_items','assignments','findings','attachments','vehicles'])assert.ok(cleanup.includes(table),table);
 assert.doesNotMatch(cleanup,/employees|appointments|sessions/);
});
test('OCR redundant pass skipped only for two matching complete reads and all task rows',()=>{
 const pass={output:{order_number:'SO123456',vin:'WAUZZZ4G5JN095200',make:'Audi',model:'A6',license:'12-34567',mileage:'58986'},geometry:{table:{anchors:[{},{}]}},rows:new Map([['10000','Inspection'],['20000','Check noise']])};
 assert.equal(cleanScanAgreement([pass]),false);
 assert.equal(cleanScanAgreement([pass,{...pass}]),true);
 assert.equal(cleanScanAgreement([pass,{...pass,output:{...pass.output,license:'11-34567'}}]),false);
 assert.equal(cleanScanAgreement([pass,{...pass,rows:new Map([['10000','Inspection']])}]),false);
});
