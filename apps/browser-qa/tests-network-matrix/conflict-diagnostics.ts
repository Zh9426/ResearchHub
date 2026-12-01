import type {Page,Response} from '@playwright/test';

/** Runs in the browser. Only fixed-message booleans and bounded counts leave it. */
export function readConflictAlerts(){
 const all=[...document.querySelectorAll('[role="alert"]')];
 if(all.length>10000)return {state:'UNAVAILABLE'};
 const conflict=all.filter(e=>e.matches('[data-testid="conflict-error"]'));
 const recordStatus=all.filter(e=>!conflict.includes(e)&&e.closest('[data-testid="record-sync-status"]'));
 const has=(rows:Element[],text:string)=>rows.some(e=>(e.textContent??'').includes(text));
 return {state:'AVAILABLE',total:all.length,conflict:conflict.length,recordStatus:recordStatus.length,
  other:all.length-conflict.length-recordStatus.length,
  conflictChanged:has(conflict,'CONFLICT_CHANGED')||has(conflict,'检测到其他标签页修改'),
  inputRetained:has(conflict,'输入已保留'),statusReadFailed:has(recordStatus,'状态读取失败')};
}

/** Passive observation only: no routing, retries, or request/response persistence. */
export function observePcResolve(pc:Page){
 let command:Record<string,unknown>={state:'UNAVAILABLE'},seen=0,closed=false;
 const pending:Promise<void>[]=[];
 const observe=(response:Response)=>{
  const request=response.request();
  if(request.method()!=='POST'||response.url()!=='http://127.0.0.1:3315/api/command')return;
  try{if(request.postDataJSON()?.operation!=='resolve')return;}catch{return;}
  seen++;
  const task=(async()=>{
   try{
    const value=await response.json();
    if(closed)return;
    const status=response.status();
    command=seen===1&&Number.isInteger(status)&&status>=100&&status<=599
     ?{state:'AVAILABLE',kind:'PC_RESOLVE',status,errorCode:value?.error==='HEADS_CAS'?'HEADS_CAS':value?.error==='WORK_CAS'?'WORK_CAS':'UNKNOWN'}
     :{state:'UNAVAILABLE'};
   }catch{if(!closed)command={state:'UNAVAILABLE'};}
  })();pending.push(task);
 };
 pc.on('response',observe);
 return {async finish(){
  pc.off('response',observe);
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   await Promise.race([Promise.all(pending),new Promise<void>(done=>{timer=setTimeout(()=>{command={state:'UNAVAILABLE'};closed=true;done();},1000);})]);
   return seen===1?command:{state:'UNAVAILABLE'};
  }finally{closed=true;if(timer)clearTimeout(timer);}
 }};
}

export async function conflictFailureDiagnostic(pc:Page,observer:ReturnType<typeof observePcResolve>){
 let command:Record<string,unknown>={state:'UNAVAILABLE'},alerts:Record<string,unknown>={state:'UNAVAILABLE'};
 try{command=await observer.finish();}catch{command={state:'UNAVAILABLE'};}
 try{alerts=await pc.evaluate(readConflictAlerts);}catch{alerts={state:'UNAVAILABLE'};}
 return {version:1,command,alerts};
}
