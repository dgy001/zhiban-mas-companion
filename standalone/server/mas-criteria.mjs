import { canonicalUnit } from './measurement-units.mjs';
const rules = [
  {key:'ferritin',label:'铁蛋白',unit:'ng/mL',threshold:'>684 ng/mL',test:n=>n>684},
  {key:'platelets',label:'血小板',unit:'×10⁹/L',threshold:'≤181 ×10⁹/L',test:n=>n<=181},
  {key:'ast',label:'AST',unit:'U/L',threshold:'>48 U/L',test:n=>n>48},
  {key:'triglycerides',label:'甘油三酯',unit:'mg/dL',threshold:'>156 mg/dL',test:n=>n>156},
  {key:'fibrinogen',label:'纤维蛋白原',unit:'mg/dL',threshold:'≤360 mg/dL',test:n=>n<=360}
];
const normalized=o=>{
  const unit=(canonicalUnit(o.key,o.unit)||o.unit).replace(/\s/g,'').replace(/[μµ]/g,'u').toLowerCase();
  if(!Number.isFinite(o.value)||o.value<0||/[<>≤≥]/.test(o.original||''))return null;
  if(o.key==='ferritin'&&['ng/ml','ug/l'].includes(unit))return o.value;
  if(o.key==='platelets'&&['×10^9/l','10^9/l','×10⁹/l','10⁹/l','10*9/l','x10^9/l'].includes(unit))return o.value;
  if(o.key==='ast'&&['u/l','iu/l'].includes(unit))return o.value;
  if(o.key==='triglycerides')return unit==='mmol/l'?o.value*88.57:unit==='mg/dl'?o.value:null;
  if(o.key==='fibrinogen')return unit==='g/l'?o.value*100:unit==='mg/dl'?o.value:null;
  return null;
};
export function latestMasComparison(records) {
  const relevant=(records.observations||[]).filter(o=>rules.some(r=>r.key===o.key)&&/^\d{4}-\d{2}-\d{2}$/.test(o.date||'')&&Number.isFinite(Date.parse(o.date))&&new Date(o.date).toISOString().slice(0,10)===o.date);
  const date=relevant.map(o=>o.date).sort().at(-1);
  if(!date)return null;
  const rows=rules.map(({test,...rule})=>{
    const points=relevant.filter(o=>o.date===date&&o.key===rule.key);
    const values=points.map(normalized);
    const usable=values.length&&values.every(v=>v!==null)&&new Set(values.map(v=>Number(v.toPrecision(10)))).size===1;
    return {...rule,points,value:usable?values[0]:null,met:usable?test(values[0]):null};
  });
  const additional=rows.slice(1).filter(r=>r.met===true).length;
  return {date,rows,additional,numericalMatch:rows[0].met===true&&additional>=2};
}

