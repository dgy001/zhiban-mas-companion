// Only one-to-one unit equivalences are canonicalized here. In particular,
// D-dimer FEU and DDU, missing units, and different specimens stay separate.
export function canonicalUnit(key,unit){
 const u=String(unit||'').replace(/\s/g,'').replace(/[µμ]/g,'u').toLowerCase();
 if(key==='ferritin'&&['ng/ml','ug/l'].includes(u))return 'ng/mL';
 if(['platelets','wbc','neutrophils'].includes(key)&&['×10^9/l','x10^9/l','*10^9/l','10^9/l','×10⁹/l','x10⁹/l','*10⁹/l','10⁹/l','10*9/l','10^3/ul','×10^3/ul','x10^3/ul','*10^3/ul','10³/ul','×10³/ul'].includes(u))return '×10^9/L';
 if(['ast','alt','ldh'].includes(key)&&['u/l','iu/l'].includes(u))return 'U/L';
 if(key==='d_dimer'&&['ug/mlfeu','mg/lfeu'].includes(u))return 'mg/L FEU';
 if(key==='d_dimer'&&['ug/mlddu','mg/lddu'].includes(u))return 'mg/L DDU';
 if(key==='crp'&&u==='mg/l')return 'mg/L';
 if(['hemoglobin','fibrinogen'].includes(key)&&u==='g/l')return 'g/L';
 if(key==='triglycerides'&&u==='mmol/l')return 'mmol/L';
 return null;
}
const refsUnion=(a=[],b=[])=>[...new Map([...a,...b].map(r=>[`${r.fileId}:${r.page}`,r])).values()];
const rangeSignature=r=>r?JSON.stringify([r.lower,r.upper,r.unit]):'';
export function consolidateObservations(observations){
 const groups=new Map();
 for(const raw of observations){
  const unit=canonicalUnit(raw.key,raw.unit)||raw.unit;
  const range=raw.referenceRange?{...raw.referenceRange,unit:canonicalUnit(raw.key,raw.referenceRange.unit)||raw.referenceRange.unit}:null;
  const current={...raw,unit,referenceRange:range,reportedUnits:[raw.unit],observationIds:[raw.observationId].filter(Boolean)};
  // Keep different values and inequalities separate. Matching copied readings
  // retain all original locations and all original correction identities.
  const signature=JSON.stringify([raw.key,raw.date,raw.value,unit,(raw.original||'').match(/[<>≤≥]/g)||[]]);
  const prior=groups.get(signature);
  if(!prior){groups.set(signature,current);continue;}
  prior.sourceRefs=refsUnion(prior.sourceRefs,current.sourceRefs);
  prior.observationIds=[...new Set([...prior.observationIds,...current.observationIds])];
  prior.reportedUnits=[...new Set([...prior.reportedUnits,...current.reportedUnits])];
  prior.original=[...new Set([prior.original,current.original].flatMap(x=>(x||'').split('\n')))].join('\n');
  prior.source=[...new Set([prior.source,current.source].filter(Boolean))].join('；');
  if(prior.rangeConflict)continue;
  if(!prior.referenceRange){prior.referenceRange=range;continue;}
  if(!range)continue;
  if(rangeSignature(prior.referenceRange)!==rangeSignature(range)){
   prior.referenceRange=null;prior.rangeConflict=true;
  }else prior.referenceRange={...prior.referenceRange,sourceRefs:refsUnion(prior.referenceRange.sourceRefs,range.sourceRefs)};
 }
 return [...groups.values()];
}
