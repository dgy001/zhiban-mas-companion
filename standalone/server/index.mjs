import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { configuration } from './model.mjs';
import { analyzeMonitoring, legacyMonitoring } from './monitoring.mjs';
import { withEvidence } from './evidence.mjs';
import { protectApp } from './access.mjs';
import { ensureRecords, recordBundle, recordsMetrics } from './records.mjs';
import { workQueue } from './work-queue.mjs';
import { openDatabase } from './database.mjs';

process.umask(0o077);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(root, process.env.STILL_DATA_DIR || '.local');
const casesDir = path.join(dataDir, 'cases');
const knowledgeDir = path.resolve(root, process.env.STILL_KNOWLEDGE_DIR || 'knowledge');
const uploadDir = path.join(dataDir, 'uploads');
for (const d of [dataDir, casesDir, uploadDir]) await fs.mkdir(d, { recursive: true, mode: 0o700 });
const run = promisify(execFile);
const python = process.env.STILL_PYTHON || (fsSync.existsSync(path.join(root, '.venv/bin/python3')) ? path.join(root, '.venv/bin/python3') : 'python3');
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'));
async function saveJSON(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fs.rename(temp, file);
}
function casePath(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('病例编号无效');
  return path.join(casesDir, `${id}.json`);
}
function filePath(stored) {
  const relative = path.isAbsolute(stored) ? path.relative(dataDir, stored) : stored;
  const resolved = path.resolve(dataDir, relative);
  if (!resolved.startsWith(uploadDir + path.sep)) throw new Error('材料路径无效');
  return resolved;
}
function portableCase(c, decode) {
  return { ...c, files: c.files.map(f => ({ ...f,
    path: decode ? filePath(f.path) : path.relative(dataDir, filePath(f.path)),
    images: (f.images || []).map(image => ({ ...image, path: decode ? filePath(image.path) : path.relative(dataDir, filePath(image.path)) }))
  })) };
}
const database = openDatabase(dataDir);
for (const name of await fs.readdir(casesDir)) {
  if (/^[a-f0-9-]{36}\.json$/.test(name)) database.importCase(await readJSON(path.join(casesDir,name)));
}
const readCase = async id => {
  const file=casePath(id);
  return portableCase(database.readCase(id) || await readJSON(file),true);
};
const caseWrites = new Map();
const saveCase = c => {
  const next=(caseWrites.get(c.id)||Promise.resolve()).catch(()=>{}).then(async()=>{
    const snapshot=structuredClone(portableCase(c,false));
    await saveJSON(casePath(c.id),snapshot);
    database.importCase(snapshot);
  });
  caseWrites.set(c.id,next);
  const clear=()=>{if(caseWrites.get(c.id)===next)caseWrites.delete(c.id);};
  void next.then(clear,clear);
  return next;
};
const busy = new Set();
const jobs = new Map();
function idle(id) { if (busy.has(id)) throw new Error('该病例正在分析，请等待完成或停止后再修改材料。'); }
const locks = new Map();
function locked(handler) {
  return async (req, res) => {
    const id = req.params.id;
    casePath(id);
    const previous = locks.get(id) || Promise.resolve();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    locks.set(id, gate);
    await previous;
    try { return await handler(req, res); }
    finally { release(); if (locks.get(id) === gate) locks.delete(id); }
  };
}
function caseName(c) { return c.name || c.files[0]?.name.replace(/\.[^.]+$/, '') || '未命名病例'; }
function stale(c) {
  const ids = c.analysis?.inputFileIds || [];
  return !!c.analysis && (ids.length !== c.files.length || c.files.some(f => !ids.includes(f.id)) || (c.notes||[]).some(n=>!(c.analysis.inputNoteIds||[]).includes(n.id))); 
}
function publicCase(c) {
  const job=jobs.get(c.id),bundle=recordBundle(c);
  const rawMetrics=recordsMetrics(bundle);
  const metrics=withEvidence({metrics:rawMetrics.length?rawMetrics:(c.analysis?.metrics||[])},c.files).metrics;
  const monitoring=legacyMonitoring(c.analysis);
  return {id:c.id,
    files:c.files.map(({id,name,size,pages,images})=>({id,name,size,pages:Math.max(pages.length,images?.length||0)})),
    metrics,
    analysis:monitoring?{monitoring,generatedAt:c.analysis.generatedAt}:null,analysisStale:stale(c),analysisError:c.analysisError||null,
    task:c.task||null,busy:busy.has(c.id),progress:job?{...job.progress,elapsed:Math.round((Date.now()-job.started)/1000)}:null};
}
async function extract(file, kind) {
  const dir = path.join(uploadDir, `${path.basename(file.filename)}-pages`);
  try {
    const { stdout } = await run(python, [path.join(root, 'scripts/read_document.py'), file.path, kind, dir], { maxBuffer: 64 * 1024 * 1024, timeout: 600_000 });
    return JSON.parse(stdout);
  } catch (error) {
    const last = (error.stderr || '').trim().split('\n').at(-1) || '';
    throw new Error(last.startsWith('ValueError:') ? last.replace('ValueError: ', '') : `无法读取「${file.originalname}」，请检查文件是否完整、加密或格式不受支持。`);
  }
}
async function loadKnowledge() {
  const sources = await readJSON(path.join(knowledgeDir, 'manifest.json'));
  if (!sources.length) throw new Error('固定医学资料为空。');
  for (const source of sources) {
    source.path = path.join(knowledgeDir, path.basename(source.path));
    await fs.access(source.path);
  }
  return sources;
}
const knowledge = await loadKnowledge();
const app = express();
app.disable('x-powered-by');
protectApp(app);
app.use(express.json({ limit: '12mb' }));
const allowed = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.txt', '.md', '.csv', '.docx']);
const upload = multer({
  storage: multer.diskStorage({ destination: uploadDir, filename: (_, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`) }),
  limits: { fileSize: 100 * 1024 * 1024, files: 50 },
  fileFilter: (_, file, cb) => cb(allowed.has(path.extname(file.originalname).toLowerCase()) ? null : new Error('支持 PDF、图片、Word、TXT、Markdown 和 CSV 文件。'), true)
});
app.get('/api/status', (_, res) => {
  try { const c = configuration(); res.json({ connected: true, model: c.model, sources: knowledge.length }); }
  catch (error) { res.json({ connected: false, error: error.message, sources: knowledge.length }); }
});
app.get('/api/cases', async (_, res) => {
  const entries = await Promise.all((await fs.readdir(casesDir)).filter(n => /^[a-f0-9-]{36}\.json$/.test(n)).map(async name => {
    const c = await readCase(name.slice(0, -5));
    return { id: c.id, name: caseName(c), updatedAt: c.updatedAt, fileCount: c.files.length, hasContent: !!(c.files.length || c.analysis || c.chat?.length), busy: busy.has(c.id) };
  }));
  res.json(entries.filter(c => c.hasContent).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)));
});
app.post('/api/cases', async (_, res) => {
  const c = { id: randomUUID(), files: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  await saveCase(c); res.json(publicCase(c));
});
app.get('/api/cases/:id', async (req, res) => res.json(publicCase(await readCase(req.params.id))));
app.get('/api/cases/:id/records', (req,res) => {
  casePath(req.params.id);
  if(!database.readCase(req.params.id))return res.status(404).json({error:'病例不存在。'});
  const {metric,unit}=req.query;
  res.json({storage:database.stats(req.params.id),records:typeof metric==='string'&&typeof unit==='string'
    ? {observations:database.trends(req.params.id,metric,unit)} : database.readBundle(req.params.id)});
});
app.post('/api/cases/:id/stop', async (req, res) => {
  casePath(req.params.id);
  const job = jobs.get(req.params.id);
  if (job) {
    job.controller.abort();
    await job.ready;
    await job.done;
  }
  res.json(publicCase(await readCase(req.params.id)));
});
app.post('/api/cases/:id/files', upload.array('files', 50), locked(async (req, res) => {
  const uploaded = req.files || [];
  const created = [];
  let committed=false;
  try {
    const c = await readCase(req.params.id);
    idle(c.id);
    if (!uploaded.length) throw new Error('请选择要上传的文件。');
    const hashes = new Set();
    for (const f of c.files) { f.hash ||= createHash('sha256').update(await fs.readFile(f.path)).digest('hex'); hashes.add(f.hash); }
    const unique=[];
    for (const f of uploaded) {
      const hash = createHash('sha256').update(await fs.readFile(f.path)).digest('hex');
      if (hashes.has(hash)) { await fs.rm(f.path, { force: true });continue; }
      hashes.add(hash);
      f.originalname = Buffer.from(f.originalname, 'latin1').toString('utf8');
      unique.push({f,hash});
    }
    created.push(...await workQueue(unique,4,async({f,hash})=>{
      const doc = await extract(f, 'patient');
      return { id: randomUUID(), hash, name: f.originalname, size: f.size, path: f.path, supplementFor: String(req.body?.supplementFor || '').slice(0,2000), ...doc };
    }));
    const all = [...c.files, ...created];
    if (all.flatMap(f => f.images).length > 3000) throw new Error('此病例已有超过3000页图像，请分开建立不同阶段的档案。');
    if (all.flatMap(f => f.pages).reduce((s,p) => s + p.text.length, 0) > 12_000_000) throw new Error('此病例文字超过1200万字，请分阶段建立档案。');
    c.files = all; c.updatedAt = new Date().toISOString();
    await saveCase(c);
    committed=true;
    if(created.length && req.body?.deferAnalysis!=='true')await startAnalysis(c,randomUUID());
    res.json(publicCase(c));
  } catch (error) {
    if(!committed)await Promise.all(uploaded.map(async f => { await fs.rm(f.path, { force: true }); await fs.rm(`${f.path}-pages`, { recursive: true, force: true }); }));
    throw error;
  }
}));
app.get('/api/cases/:id/files/:fileId', async (req, res) => {
  const c = await readCase(req.params.id);
  const f = c.files.find(f => f.id === req.params.fileId);
  if (!f) return res.status(404).end();
  res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.sendFile(f.path, { dotfiles: 'allow' });
});
app.get('/api/cases/:id/files/:fileId/pages/:page', async (req, res) => {
  const c = await readCase(req.params.id);
  const f = c.files.find(f => f.id === req.params.fileId);
  const n = Number(req.params.page);
  if (!f || !Number.isInteger(n) || n < 1) return res.status(404).json({ error: '原始页不存在。' });
  const page = f.pages.find(p => p.page === n);
  const image = f.images.find(p => p.page === n);
  if (!page && !image) return res.status(404).json({ error: '原始页不存在。' });
  res.json({ name: f.name, page: n, text: page?.text || '', imageUrl: image ? `/api/cases/${c.id}/files/${f.id}/pages/${n}/image` : null, fileUrl: `/api/cases/${c.id}/files/${f.id}#page=${n}` });
});
app.get('/api/cases/:id/files/:fileId/pages/:page/image', async (req, res) => {
  const c = await readCase(req.params.id);
  const f = c.files.find(f => f.id === req.params.fileId);
  const n = Number(req.params.page);
  const image = Number.isInteger(n) && f?.images.find(p => p.page === n);
  if (!image) return res.status(404).end();
  res.type('jpeg').sendFile(image.path, { dotfiles: 'allow' });
});
async function startAnalysis(c, taskId) {
  busy.add(c.id);
  const controller=new AbortController(),started=Date.now();
  const job={controller,started,case:c,progress:{phase:'reading',characters:0}};
  jobs.set(c.id,job);
  c.analysisTaskIds||=[];
  if(!c.analysisTaskIds.includes(taskId))c.analysisTaskIds.push(taskId);
  c.analysisError=null;
  c.task={id:taskId,kind:'analysis',status:'running',startedAt:new Date(started).toISOString()};
  job.ready=saveCase(c);
  try{await job.ready;}catch(error){busy.delete(c.id);jobs.delete(c.id);throw error;}
  job.done=runAnalysis(c,job).catch(()=>console.error('分析结果暂时无法保存，请检查存储空间。'));
  return job;
}
async function runAnalysis(c,job){
  try{
    await ensureRecords(c,{signal:job.controller.signal,persist:saveCase,onProgress:p=>{job.progress={...p,characters:0};}});
    job.progress={phase:'analyzing',characters:0};
    const records=recordBundle(c);
    const result=await analyzeMonitoring({c,records,knowledge,signal:job.controller.signal,onProgress:p=>{job.progress=p;}});
    if(job.controller.signal.aborted)throw new DOMException('已停止','AbortError');
    if(c.analysis){c.analysisHistory||=[];c.analysisHistory.push(c.analysis);}
    c.analysis={...result,metrics:recordsMetrics(records),timeline:records.events,
      generatedAt:new Date().toISOString(),elapsed:Math.round((Date.now()-job.started)/1000),
      inputFileIds:c.files.map(f=>f.id),inputNoteIds:(c.notes||[]).map(n=>n.id)};
    c.task.status='completed';
  }catch(error){
    c.task.status=job.controller.signal.aborted?'stopped':'failed';
    if(!job.controller.signal.aborted)c.analysisError=error.message||'本次分析未完成，资料已保存。';
  }finally{
    c.updatedAt=new Date().toISOString();c.task.endedAt=c.updatedAt;
    try{await saveCase(c);}finally{busy.delete(c.id);jobs.delete(c.id);}
  }
}

app.post('/api/cases/:id/analyze', locked(async (req, res) => {
  const c = await readCase(req.params.id);
  if (!c.files.length) return res.status(400).json({ error: '请上传病例材料后开始分析。' });
  const taskId = req.body?.taskId;
  if (typeof taskId !== 'string' || !/^[a-f0-9-]{36}$/.test(taskId)) return res.status(400).json({ error: '分析任务编号无效，请刷新页面后重试。' });
  // Repeated submissions attach to the same job, including a completed request
  // whose acknowledgement was lost. They must not incur another model call.
  const existing = jobs.get(c.id);
  if (existing && c.task?.id !== taskId) return res.status(409).json({ error: '正在处理这个病例，请完成或停止后再试。' });
  if (existing) await existing.ready;
  else if (c.task?.id !== taskId && !c.analysisTaskIds?.includes(taskId)) await startAnalysis(c, taskId);
  res.status(busy.has(c.id) ? 202 : 200).json(publicCase(await readCase(c.id)));
}));

// Resume accepted, unfinished jobs after the service restarts. The model
// request is repeated; this does not claim to recover unreturned reasoning.
for (const name of await fs.readdir(casesDir)) {
  if (!name.endsWith('.json')) continue;
  const c = await readCase(name.slice(0, -5));
  if(c.task?.status==='running'&&c.files.length){if(c.task.kind==='chat'){c.task.status='stopped';await saveCase(c);}else await startAnalysis(c,c.task.id);}
}
app.use('/api', (_, res) => res.status(404).json({ error: '接口不存在。' }));
app.use((error, req, res, next) => {
  if (!req.path.startsWith('/api')) return next(error);
  const message = error.code === 'ENOENT' ? '记录不存在，请重新上传。' : error.code === 'LIMIT_FILE_SIZE' ? '单个文件不能超过 100 MB。' : error.message || '操作未完成，请重试。';
  res.status(error.code === 'ENOENT' ? 404 : 400).json({ error: message });
});
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*path}', (_, res) => res.sendFile(path.join(root, 'dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT || 4318);
app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`知伴已启动 · 端口 ${port} · 固定资料 ${knowledge.length} 份`));
