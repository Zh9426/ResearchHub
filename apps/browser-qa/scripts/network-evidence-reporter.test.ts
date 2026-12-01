import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as reporter from './network-evidence-reporter.ts';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('phase-to-summary keeps conflict diagnostics without changing failed outcome or leaking fields',()=>{
 const dir=mkdtempSync(join(tmpdir(),'rh-diagnostic-')),previous=process.env.RH_B2_RESULTS;
 const diagnostic={version:1,command:{state:'AVAILABLE',kind:'PC_RESOLVE',status:409,errorCode:'WORK_CAS'},alerts:{state:'UNAVAILABLE'}};
 try{
  process.env.RH_B2_RESULTS=dir;
  writeFileSync(join(dir,'phase.json'),JSON.stringify({phase:'CONFLICT_STALE_COMPARE_REJECT',conflictDiagnostic:diagnostic,private:'PRIVATE_SECRET'}));
  new reporter.default().onEnd({status:'failed'} as any);
  let summary=JSON.parse(readFileSync(join(dir,'summary.json'),'utf8'));
  assert.equal(summary.status,'failed');assert.deepEqual(summary.conflictDiagnostic,diagnostic);assert.equal(JSON.stringify(summary).includes('PRIVATE_SECRET'),false);
  writeFileSync(join(dir,'phase.json'),JSON.stringify({conflictDiagnostic:{...diagnostic,body:'PRIVATE_SECRET'}}));
  new reporter.default().onEnd({status:'failed'} as any);
  summary=JSON.parse(readFileSync(join(dir,'summary.json'),'utf8'));assert.equal(summary.conflictDiagnostic,null);assert.equal(JSON.stringify(summary).includes('PRIVATE_SECRET'),false);
 }finally{if(previous===undefined)delete process.env.RH_B2_RESULTS;else process.env.RH_B2_RESULTS=previous;}
});

test('conflict failure evidence strictly rebuilds metadata and rejects private fields',()=>{
 const safe=(reporter as any).safeConflictDiagnostic;assert.equal(typeof safe,'function');
 const good={version:1,command:{state:'AVAILABLE',kind:'PC_RESOLVE',status:409,errorCode:'HEADS_CAS'},alerts:{state:'AVAILABLE',total:2,conflict:1,recordStatus:1,other:0,conflictChanged:true,inputRetained:true,statusReadFailed:true}};
 assert.deepEqual(safe(good),good);
 assert.deepEqual(safe({version:1,command:{state:'UNAVAILABLE'},alerts:{state:'UNAVAILABLE'}}),{version:1,command:{state:'UNAVAILABLE'},alerts:{state:'UNAVAILABLE'}});
 for(const value of [null,{...good,raw:'PRIVATE'}, {...good,version:true}, {...good,command:{...good.command,body:'PRIVATE'}}, {...good,command:{...good.command,errorCode:'HEADS_CAS PRIVATE'}}, {...good,command:{...good.command,status:999}}, {...good,alerts:{...good.alerts,total:999999}}, {...good,alerts:{...good.alerts,other:1}}, {...good,alerts:{...good.alerts,conflictChanged:'PRIVATE'}}, {...good,alerts:{state:'UNAVAILABLE',raw:'PRIVATE'}}])assert.equal(safe(value),null);
});
test('diagnostics export only six fixed enums and never private error fragments',()=>{
 assert.equal(typeof reporter.safeDiagnostics,'function');
 const secret='PRIVATE_SECRET_SENTINEL';
 assert.deepEqual(reporter.safeDiagnostics(secret+' arbitrary unknown failure'),[]);
 const output=reporter.safeDiagnostics(secret+" EACCES EPERM Executable doesn't exist MODULE_NOT_FOUND No usable sandbox error while loading shared libraries");
 assert.deepEqual(output,['ACCESS_DENIED','OPERATION_NOT_PERMITTED','MISSING_BROWSER','MISSING_MODULE','SANDBOX_UNAVAILABLE','MISSING_SHARED_LIBRARY']);
 assert.equal(JSON.stringify(output).includes(secret),false);
 assert.deepEqual(reporter.safeDiagnostics(secret+' Permission denied Permission denied'),['ACCESS_DENIED']);
});

test('error summaries retain category and full error hash without private text',()=>{
 assert.equal(typeof reporter.summarizeError,'function');
 const raw={message:'PRIVATE_SECRET_SENTINEL launchPersistentContext: Timeout 30000ms exceeded.',stack:'PRIVATE_STACK',name:'TimeoutError'};
 const summary=reporter.summarizeError(raw);
 assert.equal(summary.errorType,'TimeoutError');assert.match(summary.sha256,/^[a-f0-9]{64}$/);
 assert.equal(JSON.stringify(summary).includes('PRIVATE'),false);
 assert.deepEqual(summary.diagnostics,['BROWSER_LAUNCH_TIMEOUT']);
 assert.notEqual(reporter.summarizeError({...raw,stack:'different'}).sha256,summary.sha256);
 assert.equal(reporter.summarizeError({name:'PRIVATE_TYPE',message:'arbitrary private error'}).errorType,'UNKNOWN');
 assert.deepEqual(reporter.summarizeError({message:'arbitrary private error'}).diagnostics,[]);
});

test('launch diagnostics expose bounded exit status and fixed codes, never stderr argv paths or PID',()=>{
 const message='Target page, context or browser has been closed\n<launching> /PRIVATE/PATH --token=PRIVATE_SECRET\n<launched> pid=987654\n[pid=987654][err] chrome_crashpad_handler: --database is required\n[pid=987654] <process did exit: exitCode=null, signal=SIGTRAP>\n[pid=987654] <process did exit: exitCode=null, signal=SIGTRAP>';
 const summary=reporter.summarizeError({message});
 assert.deepEqual(summary.processExits,[{exitCode:null,signal:'SIGTRAP'}]);
 assert.equal(summary.diagnostics.includes('CRASHPAD_DATABASE_REQUIRED'),true);
 assert.equal(JSON.stringify(summary).includes('PRIVATE'),false);assert.equal(JSON.stringify(summary).includes('987654'),false);
 assert.deepEqual(reporter.summarizeError({message:'<process did exit: exitCode=127, signal=null>'}).processExits,[{exitCode:127,signal:null}]);
 assert.deepEqual(reporter.summarizeError({message:'<process did exit: exitCode=null, signal=SECRET_SIGNAL>'}).processExits,[{exitCode:null,signal:'OTHER'}]);
 assert.deepEqual(reporter.summarizeError({message:'private unrecognized stderr'}).processExits,[]);
 assert.deepEqual(reporter.summarizeError({message:'<process did exit: exitCode=999999, signal=null>'}).processExits,[]);
});

test('manual sync phases retain only reviewed labels, never arbitrary private content',()=>{
 const safePhase=(reporter as any).safePhase;
 assert.equal(typeof safePhase,'function');
 for(const phase of ['C_PC_BASELINE_UI','C_B_NATIVE_EDIT_UI','C_PC_READ_AND_EDIT_UI','C_CLEAN_EDITOR_REFRESH','C_PC_DIRTY_BASELINE_CAS','C_DIRTY_EDITOR_PRESERVED','C_DURABLE_NATIVE_PEER_RECEIPTS'])assert.equal(safePhase(phase),phase);
 assert.equal(safePhase('PRIVATE_SECRET_SENTINEL'),'START');assert.equal(safePhase('BAD_PROOF'),'BAD_PROOF');
});


test('manual diagnostic locations and codes are fixed and bounded',()=>{
 const summarize=reporter.summarizeError({message:'PRIVATE_SECRET',stack:'Error: PRIVATE_SECRET\n at manualRoundTrip (/PRIVATE/ROOT/tests-network/manual-roundtrip.ts:17:9)\n at /PRIVATE/ROOT/tests-network/network.spec.ts:57:3\n at /PRIVATE/other.ts:99:1'});
 assert.deepEqual((summarize as any).locations,[{file:'manual-roundtrip.ts',line:17,column:9},{file:'network.spec.ts',line:57,column:3}]);
 assert.equal(JSON.stringify(summarize).includes('PRIVATE'),false);
 assert.deepEqual((reporter.summarizeError({stack:'at /x/manual-roundtrip.ts:99999999:9'}) as any).locations,[]);
 const safe=(reporter as any).safeManualDiagnostic;assert.equal(typeof safe,'function');
 assert.equal(safe('Error: MAPPING_NOT_CONVERTED'),'MAPPING_NOT_CONVERTED');
 for(const code of ['RELAY_REJECTED','RESPONSE_MISSING','RESPONSE_TOO_LARGE','NONCANONICAL_RESPONSE']){assert.equal(safe('Error: '+code),code);assert.equal(safe('Error: '+code+' PRIVATE_SECRET'),'MANUAL_FAILURE_UNCLASSIFIED');assert.equal(safe('prefix '+code),'MANUAL_FAILURE_UNCLASSIFIED');}
 for(const raw of ['Error: PRIVATE_SECRET','Error: MAPPING_NOT_CONVERTED PRIVATE_SECRET','prefix MAPPING_NOT_CONVERTED','TypeError: Failed to fetch PRIVATE_SECRET'])assert.equal(safe(raw),'MANUAL_FAILURE_UNCLASSIFIED');
 for(const phase of ['C_B_READ_BASELINE_RUN','C_B_SAVE_RUN','C_B_STAR_RUN','C_B_SELECT_NOTE','C_B_SAVE_NOTE_FIRST','C_B_SAVE_NOTE_SECOND','C_B_UNCONFIRMED_BEFORE_SEND','C_B_SEND_PENDING','C_B_RELAY_ONLY_ASSERT','C_PC_APPLY_B_PENDING','C_B_COLLECT_PEER_RECEIPTS','C_B_PEER_ASSERT','C_B_CONFIRMATION_COUNT'])assert.equal(reporter.safePhase(phase),phase);
});


test('baseline mismatch exposes only reviewed DOM local and kernel enums',()=>{
 const safe=(reporter as any).safeBaselineDiagnostic;assert.equal(typeof safe,'function');
 for(const value of [{dom:'expected',local:'expected',kernel:'expected'},{dom:'missing',local:'missing',kernel:'missing'},{dom:'ambiguous',local:'other',kernel:'conflicted'},{dom:'hidden',local:'read_failed',kernel:'read_failed'},{dom:'other',local:'expected',kernel:'other'}])assert.deepEqual(safe(value),value);
 for(const value of [null,'PRIVATE_SECRET',{dom:'PRIVATE_SECRET',local:'expected',kernel:'expected'},{dom:'expected',local:'expected',kernel:'expected',raw:'PRIVATE_SECRET'},{dom:'expected',local:'expected'}])assert.equal(safe(value),null);
});

test('conflict diagnostics admit reviewed locations and stages only',()=>{
 for(const phase of ['CONFLICT_BASE','CONFLICT_SAME_BASE_EDITS','CONFLICT_OFFLINE_PROPOSAL','CONFLICT_STALE_COMPARE_REJECT','CONFLICT_CANDIDATE_CONVERGENCE','CONFLICT_COMPLETE'])assert.equal(reporter.safePhase(phase),phase);
 assert.equal(reporter.safePhase('CONFLICT_BASE secret'), 'START');
 const result=reporter.summarizeError({stack:'at /private/tests-network-matrix/conflict-roundtrip.ts:12:3\nat /private/tests-network-matrix/secret.ts:12:3\nat /private/tests-network-matrix/conflict.spec.ts:8:2'});
 assert.deepEqual(result.locations,[{file:'conflict-roundtrip.ts',line:12,column:3},{file:'conflict.spec.ts',line:8,column:2}]);
 assert.equal(JSON.stringify(result).includes('private'),false);assert.equal(JSON.stringify(result).includes('secret'),false);
});

test('conflict title is a fixed mapping and arbitrary titles never escape',()=>{
 assert.equal(reporter.safeTitle('C conflict actual browser pairing and candidate convergence'),'C conflict actual browser pairing and candidate convergence');
 assert.equal(reporter.safeTitle('PRIVATE_SECRET_SENTINEL'),'B2 actual browser pairing, strict TLS and narrow CORS');
});

test('import diagnostics expose only fixed stages title and paired basename',()=>{
 for(const phase of ['IMPORT_SOURCE_UI','IMPORT_SOURCE_PREPARED','IMPORT_NORMAL_PAIRING','IMPORT_PREVIEW','IMPORT_CONFIRM','IMPORT_NATIVE_SEND','IMPORT_PC_RETURN','IMPORT_COMPLETE'])assert.equal(reporter.safePhase(phase),phase);
 assert.equal(reporter.safePhase('IMPORT_CONFIRM PRIVATE_SECRET'),'START');
 const title='O explicit 3A source archive and same-identity native replay';assert.equal(reporter.safeTitle(title),title);assert.notEqual(reporter.safeTitle(title+' PRIVATE_SECRET'),title+' PRIVATE_SECRET');
 const result=reporter.summarizeError({stack:'at /PRIVATE/tests-network-matrix/import.spec.ts:22:4\nat /PRIVATE/tests-network/import.spec.ts:22:4\nat /PRIVATE/tests-network-matrix/import-secret.ts:22:4\nat /PRIVATE/tests-network-matrix/import.spec.ts:999999:4'});
 assert.deepEqual(result.locations,[{file:'import.spec.ts',line:22,column:4}]);assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
});

test('cleanup summaries keep both classified failures and drop arbitrary fields',()=>{
 const safe=(reporter as any).safeCleanup;assert.equal(typeof safe,'function');const error=reporter.summarizeError({message:'PRIVATE EPERM'});
 const value=safe({state:'FAILED',primaryError:error,errors:[error,{message:'PRIVATE',errorType:'PRIVATE',sha256:'PRIVATE',diagnostics:['PRIVATE']}],private:'PRIVATE'});
 assert.equal(value.primaryError.sha256,error.sha256);assert.equal(value.errors.length,2);assert.deepEqual(value.errors[1],{errorType:'UNKNOWN',sha256:null,diagnostics:[]});assert.equal(JSON.stringify(value).includes('PRIVATE'),false);
});
