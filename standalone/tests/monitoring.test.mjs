import test from 'node:test';
import assert from 'node:assert/strict';
import {latestMasComparison} from '../server/mas-criteria.mjs';
import {finalizeMonitoring} from '../server/monitoring.mjs';
import {recordBundle,recordsMetrics} from '../server/records.mjs';
import {openDatabase} from '../server/database.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const point=(key,value,unit,date='2026-10-17')=>({key,label:key,value,unit,date,original:`${key} ${value} ${unit}`,sourceRefs:[]});
const evaluate=observations=>latestMasComparison({observations});
const met=[point('ferritin',1000,'ng/mL'),point('platelets',181,'×10^9/L'),point('ast',49,'U/L')];
test('MAS 数值预警必须有铁蛋白超过门槛，外加四项中至少两项',()=>{
 assert.equal(evaluate(met).numericalMatch,true);
 assert.equal(evaluate(met.map(o=>o.key==='ferritin'?{...o,value:684}:o)).numericalMatch,false);
 assert.equal(evaluate(met.filter(o=>o.key!=='ferritin')).numericalMatch,false);
 assert.equal(evaluate(met.filter(o=>o.key!=='ast')).numericalMatch,false);
});
test('跨日期、未知单位、同日冲突和大于号不能拼成确定达标',()=>{
 for(const change of [{date:'2026-10-16'},{unit:'未知'},{original:'铁蛋白 >1000 ng/mL'}])assert.equal(evaluate([{...met[0],...change},...met.slice(1)]).numericalMatch,false);
 assert.equal(evaluate([...met,{...met[0],value:200}]).numericalMatch,false);
});
test('明确等值单位、甘油三酯和纤维蛋白原可可靠换算',()=>{
 const c=evaluate([point('ferritin',900,'μg/L'),point('triglycerides',2,'mmol/L'),point('fibrinogen',3.6,'g/L')]);
 assert.equal(c.numericalMatch,true);assert.equal(c.rows[4].value,360);
});
const output={level:'none',headline:'暂未触发',reasons:[],limitation:'需由医生核对适用背景',checks:[],action:{urgency:'routine',text:'复查'}};
test('同期数值达标时不能被模型的安抚性结论压低预警；旧达标结果不强制升级新评估',()=>{
 const criteria=evaluate(met);
 const result=finalizeMonitoring(output,{asOf:'2026-10-17',criteria});
 assert.equal(result.level,'second');assert.equal(result.action.urgency,'contact');assert.match(result.headline,/二级预警/);
 assert.equal(finalizeMonitoring(output,{asOf:'2026-10-18',criteria}).level,'none');
});
test('连续追加和数据库重开后，全部历史指标及来源都保留',()=>{
 const dir=mkdtempSync(join(tmpdir(),'still-monitor-'));let db;
 try{
  const doc=(id,date,value,unit)=>({id,name:id+'.txt',hash:id,path:'uploads/'+id+'.txt',pages:[{page:1,text:`铁蛋白 ${value} ${unit}`}],images:[],extractions:{chunk:{observations:[{...point('ferritin',value,unit,date),sourceRefs:[{fileId:id,page:1}]}],events:[],medications:[],facts:[],issues:[],narrative:'',pageReview:[{page:1,status:'read',detail:''}]}}});
  const c={id:'a',files:[doc('old','2026-10-10',100,'μg/L')],createdAt:'2026-10-10',updatedAt:'2026-10-10'};
  db=openDatabase(dir);db.importCase(c);
  c.files.push(doc('new','2026-10-17',1000,'ng/mL'));c.updatedAt='2026-10-17';db.importCase(c);db.close();
  db=openDatabase(dir);const restored=db.readCase('a'),metrics=recordsMetrics(recordBundle(restored));
  assert.equal(restored.files.length,2);assert.equal(metrics.length,1);assert.deepEqual(metrics[0].points.map(p=>p.value),[100,1000]);
  assert.equal(db.stats('a').documents,2);assert.equal(db.readBundle('a').observations.length,2);assert.equal(metrics[0].points[0].sourceRefs[0].fileId,'old');
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
