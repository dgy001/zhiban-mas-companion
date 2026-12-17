import {useMemo,useRef,useState} from 'react';
import {ChevronDown,TriangleAlert,CircleHelp,Check,Maximize2,Minimize2,Search,X,ArrowUpRight,ArrowDownRight,Minus} from 'lucide-react';
import {ResponsiveContainer,ComposedChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,ReferenceArea,ReferenceLine} from 'recharts';
import {SourcePage,outsideReference,type Metric,type Point} from './Evidence';
import {chartReferences,rangeLabel} from './chartReferences';
import type {MonitorCase} from './monitor-types';

const priority=['ferritin','platelets','ast','triglycerides','fibrinogen','alt','crp','wbc','neutrophils','hemoglobin','d_dimer','ldh'];
const base=(key:string)=>key.replace(/_[a-f0-9]{8,}$/,'');
const names:Record<string,string>={ferritin:'铁蛋白',platelets:'血小板',ast:'AST · 谷草转氨酶',alt:'ALT · 谷丙转氨酶',triglycerides:'甘油三酯',fibrinogen:'纤维蛋白原',crp:'CRP · C反应蛋白',wbc:'白细胞',neutrophils:'中性粒细胞',hemoglobin:'血红蛋白',d_dimer:'D-二聚体',ldh:'LDH · 乳酸脱氢酶'};
const numberFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6});
const changeFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1});
const n=(v:number)=>numberFormat.format(v);
const stamp=(s:string)=>Date.parse(`${s}T12:00:00+08:00`);
const dateBefore=(date:string,days:number)=>date?new Date(stamp(date)-days*86400000).toISOString().slice(0,10):'';
const axisNumber=(v:number)=>Math.abs(v)>=10000?`${changeFormat.format(v/10000)}万`:new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:4}).format(v);
const labels={none:'本次未触发预警',first:'一级预警 · 发现风险趋势',second:'二级预警 · 需要就医评估',insufficient:'资料不足 · 需要补查'};

function Analysis({current,onAnalyze,disabled}:{current:MonitorCase;onAnalyze:()=>void;disabled:boolean}){
 const panel=useRef<HTMLElement>(null);
 const result=current.analysis?.monitoring;
 const pending=!result||current.analysisStale;
 const level=pending?'insufficient':result.level;
 const sections=[['assessment','结论'],['suggested-checks','检查建议'],['next-step','下一步'],['reasoning','判断依据']];
 function navigate(id:string){
  const container=panel.current,target=container?.querySelector<HTMLElement>(`#${id}`);
  if(!container||!target)return;
  const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  if(matchMedia('(max-width: 800px)').matches){target.scrollIntoView({block:'start',behavior});return;}
  const controls=container.querySelector('.report-controls')!;
  container.scrollTo({top:container.scrollTop+target.getBoundingClientRect().top-container.getBoundingClientRect().top-controls.getBoundingClientRect().height-12,behavior});
 }
 return <aside ref={panel} id="analysis" className={`analysis ${level}`} aria-label="MAS 趋势判断与后续建议">
  <div className="report-controls"><header className="report-heading"><h2>分析报告</h2>{current.busy?<small>正在更新</small>:!pending&&<time>资料截至 {result.asOf||'日期待确认'}</time>}</header>
   {!pending&&<nav className="report-nav" aria-label="报告分区">{sections.map(([id,label])=><a key={id} href={`#${id}`} onClick={e=>{e.preventDefault();navigate(id);}}>{label}</a>)}</nav>}
  </div>
  <section id="assessment" className="assessment report-section">
   <header className="section-title"><span className="section-number">01</span><h2>MAS 趋势判断</h2></header>
   <div className="warning-label">{level==='none'?<Check size={18}/>:level==='insufficient'?<CircleHelp size={18}/>:<TriangleAlert size={18}/>}<strong>{pending?(current.busy?'正在结合全部病历分析':'等待分析'):labels[level]}</strong></div>
   {!pending&&<h3 className="assessment-headline">{result.headline}</h3>}
   {pending&&<p className="pending-copy">{current.busy?'新旧病历会一并纳入判断，已整理的指标可继续查看。':'病历已保存。分析后会显示是否出现 MAS 趋势，以及需要补查什么。'}</p>}
   {pending&&!current.busy&&<button className="primary" disabled={disabled} onClick={onAnalyze}>{current.analysisError?'重试分析':'分析全部病历'}</button>}
  </section>
  {!pending&&<section id="suggested-checks" className="recommendations report-section"><header className="section-title"><span className="section-number">02</span><h2>检查建议</h2></header>
   {(result.testingGoalPoints?.length||result.testingGoal)&&<div className="testing-purpose"><h3>这轮检查要弄清什么</h3>{result.testingGoalPoints?.length?<ul className="testing-goal-points">{result.testingGoalPoints.map((point,i)=><li key={i}>{point}</li>)}</ul>:<p className="testing-goal">{result.testingGoal}</p>}</div>}
   <div className="check-list">{result.checks.map((c,i)=><article className="check-item" key={i}>
    {c.priority&&<div className={`check-priority ${c.priority}`}>{c.priority==='first'?'优先建议':c.priority==='conditional'?'满足条件再加查':'按原计划随访'}</div>}
    <div className="check-heading"><h3>{c.name}</h3>{c.kind==='missing'&&<span>缺结果</span>}</div>
    {!!c.items?.length&&<ul className="check-tests" aria-label="建议检查项目">{c.items.map((item,j)=><li key={j}><strong>{item.name}</strong><span>{item.purpose}</span></li>)}</ul>}
    <dl className="check-facts">
     {c.condition&&<div><dt>适用情况</dt><dd>{c.condition}</dd></div>}
     {(c.timingPoints?.length||c.timing)&&<div className="check-timing"><dt>建议时间</dt><dd>{c.timingPoints?.length?<ul className="check-timing-points">{c.timingPoints.map((point,j)=><li key={j}>{point}</li>)}</ul>:c.timing}</dd></div>}
     {c.reason&&<div><dt>为什么查</dt><dd>{c.reason}</dd></div>}
     {c.watchFor&&<div><dt>结果怎么看</dt><dd>{c.watchFor}</dd></div>}
    </dl>
   </article>)}</div>
  </section>}
  {!pending&&<section id="next-step" className="next-step report-section"><header className="section-title"><span className="section-number">03</span><h2>接下来怎么做</h2></header>
   {result.action.text&&<p className="action-text">{result.action.text}</p>}
  </section>}
  {!pending&&<section id="reasoning" className="reasoning report-section"><header className="section-title"><span className="section-number">04</span><h2>判断依据</h2></header>
   <ol className="reasons">{result.reasons.map((r,i)=><li key={i}><p>{r.text}</p></li>)}</ol>
   {result.limitation&&<div className="uncertainty"><h3>还不能确定什么</h3><p className="limitation">{result.limitation}</p></div>}
  </section>}
  {!pending&&<footer className="analysis-footer">上传新病历后自动更新，历次记录持续保留。<br/>预警用于提醒复查和就医，诊断由医生结合病情确定。</footer>}
 </aside>;
}

function ChartRow({metric,caseId,domain}:{metric:Metric;caseId:string;domain:[number,number]}){
 const [expanded,setExpanded]=useState(false),[selected,setSelected]=useState<Point|null>(null);
 const points=metric.points,latest=points.at(-1)!;
 const byDate=new Map<string,Set<number>>();
 for(const p of points){if(!byDate.has(p.date))byDate.set(p.date,new Set());byDate.get(p.date)!.add(p.value);}
 const conflicts=new Set([...byDate].filter(([,v])=>v.size>1).map(([d])=>d));
 const conflict=conflicts.has(latest.date),refs=chartReferences(points,metric.unit),outside=!conflict&&!!refs.range&&outsideReference(latest);
 const delta=refs.previous&&!conflict?latest.value-refs.previous.value:null;
 const percent=delta!==null&&refs.previous?.value?delta/Math.abs(refs.previous.value)*100:null;
 const crossYear=new Date(domain[0]).getUTCFullYear()!==new Date(domain[1]).getUTCFullYear();
 const label=names[base(metric.key)]||metric.label;
 const status=conflict?'同日有不同结果':!refs.range?'未提供参考范围':outside?(refs.range.upper!==null&&latest.value>refs.range.upper?'高于参考范围':'低于参考范围'):'参考范围内';
 const data=points.map(p=>({...p,time:stamp(p.date),lineValue:conflicts.has(p.date)?null:p.value}));
 const open=(p:Point)=>{setSelected(p);setExpanded(true);};
 return <article className={`chart-row ${expanded?'expanded':''}`} aria-label={`${label}趋势`}>
  <div className="reading"><h3>{label}</h3><div className={`reading-value ${outside?'abnormal':''}`}>{conflict?'待核对':n(latest.value)}<span>{metric.unit||'单位待确认'}</span></div>
   <time className="reading-date">{latest.date}</time><div className={`reading-status ${outside?'abnormal':''}`}>{status}</div>
   {delta!==null&&<div className="delta" title={`较 ${refs.previous!.date} 的 ${n(refs.previous!.value)} ${metric.unit}`}>
    {delta>0?<ArrowUpRight size={14}/>:delta<0?<ArrowDownRight size={14}/>:<Minus size={14}/>}<span>{percent!==null?`${changeFormat.format(Math.abs(percent))}%`:n(Math.abs(delta))}</span><small>较 {refs.previous!.date.slice(5).replace('-','/')}</small></div>}
  </div>
  <div className="chart-content"><div className="plot"><ResponsiveContainer width="100%" height={expanded?290:142}><ComposedChart data={data} syncId="records" syncMethod="value" margin={{top:12,right:12,left:0,bottom:0}}>
   <CartesianGrid vertical={false} stroke="#e7eceb" strokeDasharray="3 4"/>
   <XAxis type="number" dataKey="time" domain={domain} tickFormatter={v=>new Date(v).toISOString().slice(crossYear?2:5,10).replaceAll('-','/')} tick={{fontSize:10,fill:'#77817e'}} tickCount={5} height={24} axisLine={false} tickLine={false} minTickGap={28}/>
   <YAxis domain={['auto','auto']} tickFormatter={axisNumber} tick={{fontSize:10,fill:'#77817e'}} tickCount={3} axisLine={false} tickLine={false} width={43}/>
   {refs.range&&refs.range.lower!==null&&refs.range.upper!==null&&<ReferenceArea y1={refs.range.lower} y2={refs.range.upper} fill="#318475" fillOpacity={.07} strokeOpacity={0} ifOverflow="extendDomain"/>}
   {refs.range&&[refs.range.lower,refs.range.upper].filter((v):v is number=>v!==null).map((v,i)=><ReferenceLine key={i} y={v} stroke="#a5bdb4" strokeDasharray="4 4" ifOverflow="extendDomain"/>)}
   <Line type="linear" dataKey="lineValue" stroke="#277a6b" strokeWidth={byDate.size>1?2:0} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false}/>
   <Line dataKey="value" stroke="none" activeDot={false} isAnimationActive={false} dot={(p:any)=>{const abnormal=outsideReference(p.payload);return <g key={`${p.payload.time}-${p.index}`} tabIndex={0} role="button" aria-label={`${p.payload.date} ${n(p.payload.value)} ${metric.unit}，查看原报告`} onClick={()=>open(p.payload)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(p.payload);}}} style={{cursor:'pointer'}}><circle cx={p.cx} cy={p.cy} r={10} fill="transparent"/><circle cx={p.cx} cy={p.cy} r={expanded?4:3} fill={abnormal?'#c98a38':'#fff'} stroke={abnormal?'#a16b23':'#277a6b'} strokeWidth={1.3}/></g>;}}/>
   <Tooltip cursor={{stroke:'#9cafaa',strokeDasharray:'3 3'}} content={({active,payload})=>{if(!active||!payload?.length)return null;const p=payload[0].payload as Point;return <div className="chart-tooltip"><strong>{p.date}</strong><span>{n(p.value)} {metric.unit}</span>{p.referenceRange&&<small>本次参考 {rangeLabel(p.referenceRange)}</small>}<small>点圆点查看原报告</small></div>;}}/>
  </ComposedChart></ResponsiveContainer></div>
   <div className="chart-footer"><span>{refs.range?`末次参考 ${rangeLabel(refs.range)}`:status} · {byDate.size>1?`${points.length} 次记录`:'单次检查'}</span><button onClick={()=>{if(expanded)setSelected(null);setExpanded(!expanded);}} aria-expanded={expanded} aria-label={`${expanded?'收起':'放大'}${label}图表`}>{expanded?<Minimize2 size={13}/>:<Maximize2 size={13}/>}<span>{expanded?'收起':'放大'}</span></button></div>
  </div>
  {expanded&&conflicts.size>0&&<p className="chart-note">同一天存在不同数值，保留各点并断开连线，请查看对应原报告。</p>}
  {selected&&<div className="selected-point"><header><strong>{selected.date} · {n(selected.value)} {metric.unit}</strong><button aria-label="收起原报告" onClick={()=>setSelected(null)}><X size={16}/></button></header><p>{selected.original}</p>
   {selected.sourceRefs?.map((s,i)=><details key={`${s.fileId}-${s.page}`} open={i===0}><summary>原报告 · 第 {s.page} 页<ChevronDown size={12}/></summary><SourcePage caseId={caseId} source={s}/></details>)}
  </div>}
 </article>;
}

export function MonitorBoard({current,onAnalyze,disabled}:{current:MonitorCase;onAnalyze:()=>void;disabled:boolean}){
 const [period,setPeriod]=useState('90'),[search,setSearch]=useState(''),[limit,setLimit]=useState(24);
 const all=useMemo(()=>[...current.metrics].map(m=>({...m,points:m.points.filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&Number.isFinite(stamp(p.date))&&Number.isFinite(p.value)).sort((a,b)=>a.date.localeCompare(b.date))})).filter(m=>m.points.length).sort((a,b)=>{
  const rank=(m:Metric)=>m.unit&&priority.includes(base(m.key))?priority.indexOf(base(m.key)):100;
  return rank(a)-rank(b)||b.points.length-a.points.length||a.label.localeCompare(b.label,'zh-CN');
 }),[current.metrics]);
 const latestDate=all.flatMap(m=>m.points.map(p=>p.date)).sort().at(-1)||'';
 const start=period==='all'?'':dateBefore(latestDate,Number(period));
 const inPeriod=all.map(m=>({...m,points:m.points.filter(p=>!start||p.date>=start)})).filter(m=>m.points.length);
 const matches=inPeriod.filter(m=>`${m.label} ${names[base(m.key)]||''} ${m.unit}`.toLowerCase().includes(search.trim().toLowerCase()));
 const visible=matches.slice(0,limit),dates=inPeriod.flatMap(m=>m.points.map(p=>p.date)).sort();
 let min=stamp(dates[0]||latestDate),max=stamp(dates.at(-1)||latestDate);
 if(min===max){min-=43200000;max+=43200000;}
 const domain:[number,number]=[min,max];
 const result=current.analysis?.monitoring;
 return <><nav className="mobile-jump" aria-label="页面内容"><a href="#charts">指标趋势</a><a href="#analysis" className={current.analysisStale?'':result?.level}>{current.analysisStale?'待更新预警':result?labels[result.level]:'趋势判断与建议'} ↓</a></nav>
  <div className="workspace"><section id="charts" className="catalog" aria-label="各项指标的历史趋势">
   <header className="catalog-heading"><div><h1>指标趋势 <span>{inPeriod.length} 项</span></h1><p>{latestDate?`最近报告 ${latestDate}`:'正在整理病历中的检查指标'}</p></div><label className="period-select">时间范围<select aria-label="图表时间范围" value={period} onChange={e=>{setPeriod(e.target.value);setLimit(24);}}><option value="90">最近报告前 90 天</option><option value="30">最近报告前 30 天</option><option value="all">全部历史</option></select></label></header>
   <div className="catalog-tools"><label className="search"><Search size={15}/><input type="search" aria-label="搜索指标" placeholder="搜索指标" value={search} onChange={e=>{setSearch(e.target.value);setLimit(24);}}/></label><div className="legend"><span><i/>检查结果</span><span><i className="range"/>参考范围</span><span><i className="out"/>超出范围</span></div></div>
   {[{title:'MAS 重点指标',metrics:visible.filter(m=>priority.slice(0,5).includes(base(m.key)))},{title:'其他检查指标',metrics:visible.filter(m=>!priority.slice(0,5).includes(base(m.key)))}].filter(g=>g.metrics.length).map(group=><section className="metric-group" key={group.title} aria-label={group.title}>
    <header className="metric-group-heading"><h2>{group.title}</h2><span>{group.metrics.length} 项已显示</span></header>
    <div className="chart-list">{group.metrics.map(m=><ChartRow key={`${current.id}-${m.key}-${period}`} metric={m} caseId={current.id} domain={domain}/>)}</div>
   </section>)}
   {!visible.length&&<p className="empty">{search?'没有找到这个指标。':current.busy?'读取中的指标会陆续显示。':'当前时段没有可绘图的数值。'}</p>}
   {matches.length>visible.length&&<button className="show-more" onClick={()=>setLimit(n=>n+24)}>显示更多指标<ChevronDown size={16}/><span>{visible.length} / {matches.length}</span></button>}
   <p className="catalog-footnote">按 MAS 相关指标优先排列。点击数据点可查看原报告；图表时间范围不影响 AI 对全部病历的分析。</p>
  </section><Analysis current={current} onAnalyze={onAnalyze} disabled={disabled}/></div></>;
}
