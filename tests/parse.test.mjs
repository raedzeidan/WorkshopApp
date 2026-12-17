import test from 'node:test';
import assert from 'node:assert/strict';
// Vite's import.meta.env is not available in plain Node; parse input logic is exported from the module.
test('schema contains operational entities and order validation',async()=>{const {readFile}=await import('node:fs/promises');const s=await readFile(new URL('../db/schema.sql',import.meta.url),'utf8');for(const t of ['employees','sessions','vehicles','assignments','work_items','findings','attachments','vehicle_events','notifications','appointments'])assert.match(s,new RegExp('CREATE TABLE IF NOT EXISTS '+t));assert.match(s,/SO\[0-9\]\{6\}/)});
test('bilingual dictionary covers all English UI keys',async()=>{const {en,ar}=await import('../src/i18n.js');assert.deepEqual(Object.keys(en).filter(k=>!(k in ar)),[])});
