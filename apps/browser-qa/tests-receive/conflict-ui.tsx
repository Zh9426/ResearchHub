import React from 'react';
import {createRoot} from 'react-dom/client';
import {ConflictPanel} from '../src/sync/ConflictPanel';
import {BrowserConflicts} from '../src/sync/conflicts';
import {RecordSyncPanel} from '../src/sync/RecordSyncPanel';
import type {ConflictRecord} from '../src/sync/conflicts';
export async function mountConflictUI(q:any){
 const f=await q.fixture();await(await q.sealer.authorization()).install(f.wrapper,{ownerRoot:f.binding.trust.owner_root,recoveryRoot:f.binding.trust.recovery_root,grant:f.grant});
 const receiver=await q.sealer.receiver(),base=f.transaction('SYNTHETIC UI BASE');await receiver.receive(f.project.id,await f.page([base]));
 const oid=base.changes[0].object_id,parent=await q.digest(base.changes[0]);const local=(await q.commands.snapshot()).objects.find((o:any)=>o.id===oid);await q.commands.save({...local,body:'SYNTHETIC UI local'});const op=(await q.commands.snapshot()).operations.find((o:any)=>o.object_id===oid);await q.adapter.convert(op.id);
 const addRemote=async(content:string)=>{const cursor=await q.meta('relay-cursor:'+f.project.id),tx=f.transaction('SYNTHETIC UI BASE',oid,[parent],[base.transaction_id]);tx.changes[0].payload.content=content;await receiver.receive(f.project.id,await f.page([tx],cursor.cursor,cursor.chain_digest));};
 await addRemote('SYNTHETIC UI remote');const host=document.createElement('div');document.body.append(host);const root=createRoot(host),service=new BrowserConflicts(q.open);
 const initial=(await service.list(f.project.id)).find(r=>r.object_id===oid)!;
 let release:(()=>void)|undefined;const wrapped={resolve:async(record:typeof initial,document:Record<string,unknown>)=>{q.conflictUI.submitted=structuredClone(record);await service.resolve(record,document);},list:async(project:string)=>{if(release)await new Promise<void>(ok=>{q.conflictUI.release=()=>{release=undefined;ok();};});return service.list(project);}};
 const failedRead=async()=>{throw Error('TEST_ONLY_RECORD_STATUS_READ_FAILURE');};
 const render=()=>root.render(<><RecordSyncPanel draft={local} dirty={false} read={failedRead} refreshToken={0}/><ConflictPanel service={wrapped} project={f.project.id} refreshToken={Math.random()} refresh={async()=>{render();}}/></>);
 q.conflictUI={oid,initial:structuredClone(initial),durable:async()=>({snapshot:await q.commands.snapshot(),kernel:await q.meta('record-kernel:'+f.project.id)}),addThird:async()=>{release=()=>{};await addRemote('SYNTHETIC UI third');render();},unmount:()=>{root.unmount();host.remove();}};render();
}

/** Presentation-only fixture: frozen module labels and lossless unknown context fields. */
export async function mountContextConflictUI(q:any){
 const localDevice=crypto.randomUUID(),remoteDevice=crypto.randomUUID();
 const shared={title:'SYNTHETIC 冻结模块比较',is_highlighted:false,status:'planned',scientific_outcome:'unknown'};
 const a={...shared,run_type:'simulation',context_data:{repository:'SYNTHETIC local repository',remote_only:'SYNTHETIC old field',unknown_key:'SYNTHETIC unknown retained'}};
 const b={...shared,run_type:'experiment',context_data:{repository:'SYNTHETIC remote repository',remote_only:'SYNTHETIC remote field',unknown_key:'SYNTHETIC unknown retained'}};
 const record:ConflictRecord={object_id:crypto.randomUUID(),object_type:'ResearchRun',local_device_id:localDevice,work:null,pending:null,audit:[],cas:null,trusted:{status:'conflicted',heads:['a'.repeat(64),'b'.repeat(64)],base_revision:'c'.repeat(64),base:{...shared,run_type:'simulation',context_data:{repository:'SYNTHETIC base repository'}},accepted:null,candidates:[{revision:'a'.repeat(64),transaction_id:crypto.randomUUID(),device_id:localDevice,state:'CANDIDATE',document:a},{revision:'b'.repeat(64),transaction_id:crypto.randomUUID(),device_id:remoteDevice,state:'CANDIDATE',document:b}]}};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const service={list:async()=>[record],resolve:async(_:ConflictRecord,document:Record<string,unknown>)=>{q.contextConflictUI.submitted=document;}};
 q.contextConflictUI={record,unmount:()=>{root.unmount();host.remove();}};
 root.render(<ConflictPanel service={service} project="SYNTHETIC" refreshToken={0} refresh={async()=>{}} moduleSnapshot={{context_fields:[{id:'repository',name:'冻结代码仓库',run_types:['simulation']},{id:'remote_only',name:'冻结实验字段',run_types:['experiment']}]}}/>);
}
