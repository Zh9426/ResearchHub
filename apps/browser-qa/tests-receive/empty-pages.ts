/** TEST_ONLY: empty verified polls preserve the complete native business stores. */
export async function emptyPages(q:any){
 const receiver=await q.sealer.receiver(),installer=await q.sealer.authorization(),passed:string[]=[];
 const f=await q.fixture();await installer.install(f.wrapper,{ownerRoot:f.binding.trust.owner_root,recoveryRoot:f.binding.trust.recovery_root,grant:f.grant});
 const snapshot=async()=>{const db=await q.open();try{return await new Promise<string>((ok,no)=>{const tx=db.transaction(['objects','operations','audit','meta'],'readonly'),out:any={};for(const name of ['objects','operations','audit','meta']){const r=tx.objectStore(name).getAll();r.onsuccess=()=>out[name]=r.result;}tx.oncomplete=()=>ok(JSON.stringify(out));tx.onabort=()=>no(tx.error);});}finally{db.close();}};
 const initial=await snapshot();await receiver.receive(f.project.id,{rows:[],cursor:0,chain_digest:'0'.repeat(64),has_more:false});
 if(initial!==await snapshot())throw Error('INITIAL_EMPTY_PAGE_DURABLE_STATE_CHANGED');
 passed.push('initial-empty-page-no-kernel-or-cursor-write');
 const first=await f.page([f.transaction('SYNTHETIC empty poll baseline')]);await receiver.receive(f.project.id,first);
 const empty={rows:[],cursor:first.cursor,chain_digest:first.chain_digest,has_more:false};
 const before=await snapshot();
 for(let i=0;i<2;i++){const result=await receiver.receive(f.project.id,empty);if(result.cursor!==first.cursor||result.receipts.length||result.kernel_sequence!==1||before!==await snapshot())throw Error('EMPTY_PAGE_DURABLE_STATE_CHANGED');}
 passed.push('empty-page-twice-full-business-store-equality');
 const reject=async(name:string,code:string,page:any,hooks:any={})=>{let actual='ACCEPTED';try{await receiver.receive(f.project.id,page,hooks);}catch(e){actual=(e as Error).message;}if(actual!==code)throw Error(name+': '+actual);passed.push(name);};
 await reject('empty-page-bad-chain-rejected','CHAIN_DIGEST_MISMATCH',{...empty,chain_digest:'0'.repeat(64)});
 await reject('empty-page-abort-hook-preserved','TEST_ONLY_RECEIVE_ABORT',empty,{abortCommit:true});
 await reject('empty-page-commit-guard-preserved','SYNTHETIC_COMMIT_GUARD',empty,{commitGuard:async()=>{throw Error('SYNTHETIC_COMMIT_GUARD');}});
 if(before!==await snapshot())throw Error('EMPTY_PAGE_REJECTION_MUTATED_STORES');
 let raced='';
 await reject('empty-page-kernel-race-rejected','RECEIVE_CAS_MISMATCH',empty,{beforeCommit:async()=>{const k=await q.meta('record-kernel:'+f.project.id);await q.meta(k.id,{...k,generation:k.generation+1});raced=await snapshot();}});
 if(raced!==await snapshot())throw Error('EMPTY_PAGE_KERNEL_RACE_EXTRA_WRITE');
 await reject('empty-page-authorization-race-rejected','AUTHORIZATION_NOT_READY',empty,{beforeCommit:async()=>{const a=await q.meta('authorization:'+f.project.id);await q.meta(a.id,{...a,generation:a.generation+1});raced=await snapshot();}});
 if(raced!==await snapshot())throw Error('EMPTY_PAGE_AUTHORIZATION_RACE_EXTRA_WRITE');
 return passed;
}
