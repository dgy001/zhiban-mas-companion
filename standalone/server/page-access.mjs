import express from 'express';
import {createHmac,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const derive=promisify(scrypt);
const cookieName='zhiban_session_v1';
const lifetime=7*24*60*60;
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);

export function createAccessRouter(env=process.env){
  const router=express.Router();
  const {STILL_ACCESS_HASH:hash,STILL_ACCESS_SALT:salt,STILL_SESSION_SECRET:secret}=env;
  if(!hash&&!salt&&!secret)return router; // Local-only installations retain their existing flow.
  if(!/^[a-f0-9]{128}$/.test(hash||'')||!/^[a-f0-9]{32,}$/.test(salt||'')||!/^[a-f0-9]{64,}$/.test(secret||''))throw new Error('访问验证配置不完整。');
  const username=env.STILL_ACCESS_USERNAME||'zhiban';
  const base=`/${(env.STILL_BASE_PATH||'').replace(/^\/+|\/+$/g,'')}/`.replace(/\/+/g,'/');
  const origin=env.STILL_PUBLIC_ORIGIN?new URL(env.STILL_PUBLIC_ORIGIN).origin:null;
  const secure=origin?.startsWith('https:')??false;
  const login=base+'auth/login';
  const sign=body=>createHmac('sha256',secret).update(body).digest('hex');
  const safeTarget=value=>{
    if(typeof value!=='string'||!value.startsWith(base)||/[\\\r\n]/.test(value))return base;
    try{
      const parsed=new URL(value,'https://local.invalid');
      if(parsed.origin!=='https://local.invalid'||!parsed.pathname.startsWith(base)||parsed.pathname.startsWith(base+'auth/'))return base;
      return parsed.pathname+parsed.search+parsed.hash;
    }catch{return base;}
  };
  const validSession=req=>{
    const token=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if(!token||token.length>1024)return false;
    const [body,signature,...extra]=token.split('.');
    if(extra.length||!signature||!equal(Buffer.from(sign(body)),Buffer.from(signature)))return false;
    try{const payload=JSON.parse(Buffer.from(body,'base64url'));return payload.user===username&&Number.isFinite(payload.exp)&&payload.exp>Date.now();}catch{return false;}
  };
  const sessionCookie=(token,maxAge=lifetime)=>`${cookieName}=${token}; Path=${base}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure?'; Secure':''}`;
  const render=(req,res,message='',status=200)=>{
    const target=safeTarget(req.body?.returnTo||req.query.returnTo);
    res.status(status).type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#edf3f2"><title>登录 · 知伴</title><style>
*{box-sizing:border-box}body{margin:0;background:#edf3f2;color:#203e45;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}header{max-width:1280px;margin:auto;padding:28px 32px;border-bottom:1px solid #d5e2e0;display:flex;gap:14px;align-items:center}header b{font-size:25px;letter-spacing:4px}header span{font-size:12px;color:#738b8d;border-left:1px solid #cad8d5;padding-left:14px}main{width:min(360px,calc(100% - 48px));margin:clamp(70px,16vh,180px) auto 48px}small{color:#527a74;letter-spacing:2px;font-size:12px}h1{font-size:32px;margin:14px 0}p{font-size:14px;line-height:1.8;color:#698286;margin:0 0 30px}label{display:block;font-size:13px;margin-top:22px}input{display:block;width:100%;font:inherit;margin-top:9px;padding:13px 14px;border:1px solid #c3d5d1;border-radius:9px;background:#f8fbfa;color:#203e45;outline:none}input:focus{border-color:#34796c;box-shadow:0 0 0 3px #34796c18}button{width:100%;border:0;border-radius:9px;margin-top:28px;padding:14px;background:#214e45;color:white;font:inherit;font-size:14px;cursor:pointer}button:hover{background:#183f37}.error{color:#a04b37;font-size:13px;margin:16px 0 0;line-height:1.7}@media(max-width:480px){header{padding:22px 24px}header span{font-size:11px}}
</style></head><body><header><b>知伴</b><span>MAS 趋势监测</span></header><main><small>欢迎回来</small><h1>进入知伴</h1><p>登录后，继续查看资料与病情记录。</p><form method="post" action="${escape(login)}"><input type="hidden" name="returnTo" value="${escape(target)}"><label for="username">账号</label><input id="username" name="username" value="${escape(username)}" autocomplete="username" required maxlength="120"><label for="password">密码</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="1024">${message?`<p class="error" role="alert">${escape(message)}</p>`:''}<button type="submit">进入知伴</button></form></main></body></html>`);
  };
  router.use((req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    if(req.path.startsWith('/auth/'))res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    next();
  });
  router.get('/auth/login',(req,res)=>validSession(req)?res.redirect(303,safeTarget(req.query.returnTo)):render(req,res));
  router.use('/auth',express.urlencoded({extended:false,limit:'8kb'}));
  const attempts=new Map();
  router.post('/auth/login',async(req,res)=>{
    if(origin&&req.get('origin')&&req.get('origin')!==origin)return render(req,res,'请从知伴页面重新登录。',403);
    const ip=req.get('x-real-ip')||req.ip;
    const now=Date.now();
    const previous=attempts.get(ip);
    const record=previous&&previous.until>now?previous:{count:0,until:now+10*60*1000};
    if(record.count>=10)return render(req,res,'尝试次数较多，请稍后再试。',429);
    record.count++;attempts.set(ip,record);
    if(attempts.size>512)attempts.delete(attempts.keys().next().value);
    const password=typeof req.body?.password==='string'?req.body.password:'';
    if(password.length>1024)return render(req,res,'账号或密码不正确。');
    const actual=await derive(password,salt,64);
    if(!equal(actual,Buffer.from(hash,'hex'))||req.body?.username!==username)return render(req,res,'账号或密码不正确。');
    attempts.delete(ip);
    const body=Buffer.from(JSON.stringify({user:username,exp:now+lifetime*1000,nonce:randomBytes(16).toString('hex')})).toString('base64url');
    res.setHeader('Set-Cookie',sessionCookie(`${body}.${sign(body)}`));
    res.redirect(303,safeTarget(req.body.returnTo));
  });
  router.post('/auth/logout',(req,res)=>{
    if(origin&&req.get('origin')&&req.get('origin')!==origin)return res.status(403).end();
    res.setHeader('Set-Cookie',sessionCookie('',0));res.redirect(303,login);
  });
  router.use((req,res,next)=>{
    if(validSession(req))return next();
    if(req.path==='/api'||req.path.startsWith('/api/'))return res.status(401).json({error:'请先登录知伴。'});
    res.redirect(303,`${login}?returnTo=${encodeURIComponent(safeTarget(base+req.url.replace(/^\//,'')))}`);
  });
  return router;
}
