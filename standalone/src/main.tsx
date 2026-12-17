import {appUrl} from './public-url';
import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Upload,LoaderCircle,Square,TriangleAlert} from 'lucide-react';
import {MonitorBoard} from './MonitorBoard';
import type {MonitorCase} from './monitor-types';
import './monitor.css';

const accept='.pdf,.png,.jpg,.jpeg,.webp,.docx,.txt,.md,.csv';
const pendingKey=(id:string)=>`still-pending-task:${id}`;
const phases:Record<string,string>={reading:'读取病历',extracting:'整理检查指标',analyzing:'分析 MAS 趋势',retrying:'正在重试连接',restoring:'恢复上次处理'};
class ApiError extends Error {constructor(message:string,public status:number){super(message);}}
async function api(url:string,init?:RequestInit){
 const response=await fetch(appUrl(url),{...init,signal:init?.signal||AbortSignal.timeout(20000)});
 const data=await response.json();
 if(!response.ok)throw new ApiError(data.error||'操作未完成',response.status);
 return data;
}
async function loadCase(id:string):Promise<MonitorCase>{
 const saved=localStorage.getItem(pendingKey(id));
 let pending;try{pending=saved?(saved.startsWith('{')?JSON.parse(saved):{taskId:saved}):null;}catch{localStorage.removeItem(pendingKey(id));}
 const current=await api(`/api/cases/${id}${pending?'/analyze':''}`,pending?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({taskId:pending.taskId})}:undefined);
 if(pending)localStorage.removeItem(pendingKey(id));
 return current;
}
function sendFiles(id:string,files:File[],progress:(ratio:number)=>void):Promise<MonitorCase>{
 const form=new FormData();form.append('deferAnalysis','true');files.forEach(file=>form.append('files',file));
 return new Promise((resolve,reject)=>{
  const request=new XMLHttpRequest();request.open('POST',appUrl(`/api/cases/${id}/files`));request.responseType='json';
  request.upload.onprogress=event=>{if(event.lengthComputable)progress(event.loaded/event.total);};
  request.upload.onload=()=>progress(1);
  request.onload=()=>request.status>=200&&request.status<300?resolve(request.response):reject(new Error(request.response?.error||'这批文件未上传成功，已保存的资料仍在。'));
  request.onerror=()=>reject(new Error('上传连接中断。可重新选择文件，重复文件会自动跳过。'));
  request.send(form);
 });
}
function App(){
 const [current,setCurrent]=useState<MonitorCase|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[dragging,setDragging]=useState(false);
 const [upload,setUpload]=useState<{total:number;done:number;ratio:number}|null>(null);
 const input=useRef<HTMLInputElement>(null),locked=useRef(false);
 const running=!!current?.busy,disabled=!ready||running||!!upload;
 function adopt(c:MonitorCase){
  setCurrent(c);setError(c.analysisError||'');localStorage.setItem('still-current-case',c.id);
  const url=new URL(location.href);url.searchParams.set('case',c.id);history.replaceState(null,'',url);
 }
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setTimeout>;
  async function restore(){try{
   const list:{id:string}[]=await api('/api/cases');
   const saved=localStorage.getItem('still-current-case');
   const id=new URLSearchParams(location.search).get('case')||(saved==='new'?null:saved||list[0]?.id);
   if(id){try{const c=await loadCase(id);if(active)adopt(c);}catch(e){if(e instanceof ApiError&&e.status===404){localStorage.removeItem('still-current-case');history.replaceState(null,'',appUrl('/'));}else throw e;}}
   if(active){setReady(true);setError(c=>c.startsWith('暂时无法连接')?'':c);}
  }catch{if(active){setError('暂时无法连接，正在恢复；已保存的病历不会丢失。');timer=setTimeout(restore,4000);}}}
  void restore();return()=>{active=false;clearTimeout(timer);};
 },[]);
 useEffect(()=>{
  if(!running||!current)return;
  let active=true,timer:ReturnType<typeof setTimeout>;const id=current.id;
  async function poll(){try{const c=await loadCase(id);if(active){adopt(c);if(!c.busy)return;}}catch(e){if(active)setError(e instanceof ApiError?e.message:'连接暂时中断，后台仍在处理。');}if(active)timer=setTimeout(poll,2000);}
  void poll();return()=>{active=false;clearTimeout(timer);};
 },[running,current?.id,current?.task?.id]);
 function begin(c:MonitorCase){
  const taskId=crypto.randomUUID();localStorage.setItem(pendingKey(c.id),JSON.stringify({taskId}));
  setCurrent({...c,busy:true,task:{id:taskId,status:'running'},progress:{phase:'reading',elapsed:0,characters:0}});setError('');
 }
 async function addFiles(files:FileList|File[]){
  if(disabled||locked.current||!files.length)return;
  locked.current=true;setError('');const list=Array.from(files);setUpload({total:list.length,done:0,ratio:0});
  try{
   let c=current;
   if(!c){c=await api('/api/cases',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});adopt(c!);}
   for(let i=0;i<list.length;i+=8){const batch=list.slice(i,i+8);c=await sendFiles(c!.id,batch,ratio=>setUpload({total:list.length,done:i,ratio:(i+batch.length*ratio)/list.length}));adopt(c);setUpload({total:list.length,done:i+batch.length,ratio:(i+batch.length)/list.length});}
   if(c&&(c.analysisStale||!c.analysis))begin(c);
  }catch(e){setError((e as Error).message);}finally{locked.current=false;setUpload(null);if(input.current)input.current.value='';}
 }
 async function stop(){if(!current)return;try{adopt(await api(`/api/cases/${current.id}/stop`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}));localStorage.removeItem(pendingKey(current.id));}catch(e){setError((e as Error).message);}}
 return <div className="monitor-app" onDragOver={e=>{e.preventDefault();if(!disabled)setDragging(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false);}} onDrop={e=>{e.preventDefault();setDragging(false);void addFiles(e.dataTransfer.files);}}>
  <header className="app-header"><div className="brand"><strong>知伴</strong><span>MAS 趋势监测</span></div><div className="header-actions">{current&&<span>{current.files.length} 份病历已保存</span>}{!!current?.files.length&&<button className="primary" disabled={disabled} onClick={()=>input.current?.click()}><Upload size={16}/>上传新病历</button>}</div></header>
  <input ref={input} type="file" multiple accept={accept} disabled={disabled} className="sr-only" aria-label="上传旧病历或新病历" onChange={e=>e.target.files&&void addFiles(e.target.files)}/>
  <main>
   {error&&<div className="error" role="alert"><TriangleAlert size={17}/><span>{error}</span></div>}
   {upload&&<section className="progress" role="status"><LoaderCircle size={16} className="spin"/><span>上传病历 · 已保存 {upload.done}/{upload.total} 份</span><progress max={1} value={upload.ratio}/><span>{Math.round(upload.ratio*100)}%</span></section>}
   {running&&!upload&&<section className="progress" role="status"><LoaderCircle size={16} className="spin"/><span>{phases[current?.progress?.phase||'reading']||'整理指标'}{current?.progress?.total?` · ${current.progress.completed||0}/${current.progress.total}`:''}</span><span className="progress-note">已有图表可继续查看</span><button onClick={()=>void stop()}><Square size={12}/>停止</button></section>}
   {!ready&&!current?<div className="empty"><LoaderCircle size={22} className="spin"/>正在打开已保存的病历</div>:current?.files.length?<MonitorBoard current={current} onAnalyze={()=>begin(current)} disabled={disabled}/>:ready&&<section className="upload-empty"><Upload size={30} strokeWidth={1.5}/><h1>上传病历，查看指标变化</h1><p>先上传全部旧病历，之后有新报告再追加。<br/>系统会保留历史记录，持续分析 MAS 趋势并给出复查建议。</p><button className="primary" disabled={disabled} onClick={()=>input.current?.click()}>选择病历文件</button><small>可多选，支持 PDF、照片、Word 或文字文件</small></section>}
  </main>
  {dragging&&<div className="drop-overlay">松开即可上传病历</div>}
 </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
