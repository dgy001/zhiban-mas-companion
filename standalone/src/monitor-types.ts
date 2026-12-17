import type {Metric,SourceRef,CaseFile} from './Evidence';
export type MonitorResult={
 version:number;asOf:string;level:'none'|'first'|'second'|'insufficient';headline:string;
 reasons:{text:string;metricKeys:string[];sourceRefs:SourceRef[]}[];
 limitation:string;testingGoal?:string;testingGoalPoints?:string[];
 checks:{name:string;items?:{name:string;purpose:string}[];kind:string;priority?:'first'|'conditional'|'routine';condition?:string;reason:string;watchFor:string;timing?:string;timingPoints?:string[]}[];
 action:{urgency:string;text:string};
};
export type MonitorCase={
 id:string;files:CaseFile[];metrics:Metric[];
 analysis:{monitoring:MonitorResult;generatedAt:string}|null;analysisStale:boolean;analysisError:string|null;
 busy:boolean;task:{id:string;status:string}|null;
 progress:{phase:string;elapsed:number;characters:number;total?:number;completed?:number}|null;
};
