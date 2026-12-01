import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {expect} from '@playwright/test';
import {openOwnedKernelBrowser,closeOwnedKernelBrowser} from './owned-kernel-browser.mjs';
import {safeConflictDiagnostic} from './network-evidence-reporter.ts';
import * as helpers from '../tests-network-matrix/conflict-diagnostics.ts';
import {withNativeUiCleanup} from './native-ui-cleanup.ts';

test('native dual alerts retain the old failure and export only counts and fixed response codes',async()=>{
 assert.equal(typeof helpers.readConflictAlerts,'function');assert.equal(typeof helpers.observePcResolve,'function');
 const parent=fileURLToPath(new URL('../../../storage/runtime/browser-sync-qa/conflict-diagnostic-unit',import.meta.url));mkdirSync(parent,{recursive:true});
 const owned=await openOwnedKernelBrowser(join(mkdtempSync(join(parent,'attempt-')),'profile'));
 await withNativeUiCleanup(async()=>{
  const pc=await owned.context.newPage();let code='HEADS_CAS';
  await pc.route('http://127.0.0.1:3315/**',async route=>{
   if(route.request().url()==='http://127.0.0.1:3315/api/command')await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:code,secret:'PRIVATE_RESPONSE'})});
   else await route.fulfill({contentType:'text/html; charset=utf-8',body:'<p role="alert" data-testid="conflict-error">CONFLICT_CHANGED 输入已保留 PRIVATE_TEXT</p><section data-testid="record-sync-status"><p role="alert">状态读取失败。 PRIVATE_TEXT</p></section>'});
  });
  await pc.goto('http://127.0.0.1:3315');
  await assert.rejects(()=>expect(pc.getByRole('alert')).toContainText('输入已保留',{timeout:100}));
  const observer=helpers.observePcResolve(pc);
  await pc.evaluate(async()=>{await fetch('/api/command',{method:'POST',body:JSON.stringify({operation:'resolve',object_id:'PRIVATE_ID',patch:{secret:'PRIVATE_BODY'}})});});
  const command=await observer.finish();
  const alerts=await pc.evaluate(helpers.readConflictAlerts);
  assert.deepEqual(command,{state:'AVAILABLE',kind:'PC_RESOLVE',status:409,errorCode:'HEADS_CAS'});
  assert.deepEqual(alerts,{state:'AVAILABLE',total:2,conflict:1,recordStatus:1,other:0,conflictChanged:true,inputRetained:true,statusReadFailed:true});
  const summary=safeConflictDiagnostic({version:1,command,alerts});assert.ok(summary);assert.equal(JSON.stringify(summary).includes('PRIVATE'),false);
  code='HEADS_CAS PRIVATE_TOKEN';const unknown=helpers.observePcResolve(pc);
  await pc.evaluate(async()=>{await fetch('/api/command',{method:'POST',body:JSON.stringify({operation:'resolve'})});});
  assert.equal((await unknown.finish()).errorCode,'UNKNOWN');
  const unrelated=helpers.observePcResolve(pc);
  await pc.evaluate(async()=>{await fetch('/api/command',{method:'POST',body:JSON.stringify({operation:'update'})});});
  assert.deepEqual(await unrelated.finish(),{state:'UNAVAILABLE'});
 },()=>closeOwnedKernelBrowser(owned));
});
