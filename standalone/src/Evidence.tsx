import {appUrl} from './public-url';
import {useEffect,useState} from 'react';
import {ArrowUpRight,LoaderCircle} from 'lucide-react';
export type SourceRef = { fileId: string; page: number };
export type ReferenceRange = { lower: number | null; upper: number | null; unit: string; original: string; sourceRefs: SourceRef[]; quoteVerified?: boolean };
export type Point = { observationId?:string; observationIds?:string[]; reportedUnits?:string[]; rangeConflict?:boolean; date: string; value: number; source: string; original: string; referenceRange?: ReferenceRange | null; sourceRefs?: SourceRef[] };
export function outsideReference(point: Point) {
  const range = point.referenceRange;
  return !!range && ((range.lower !== null && point.value < range.lower) || (range.upper !== null && point.value > range.upper));
}
export type Metric = { key: string; label: string; unit: string; meaning?:string; standardComparison?:string; explanation: string; points: Point[] };
export type CaseFile = { id: string; name: string; size: number; pages: number; supplementFor?:string };
type PageSource = { name: string; page: number; text: string; imageUrl: string | null; fileUrl: string };
export function SourcePage({ caseId, source }: { caseId: string; source: SourceRef }) {
  const [page, setPage] = useState<PageSource | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setPage(null); setError(false);
    fetch(appUrl(`/api/cases/${caseId}/files/${source.fileId}/pages/${source.page}`), { signal: controller.signal })
      .then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setPage).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [caseId, source.fileId, source.page]);
  if (error) return <p className="source-error">暂时无法打开这一页。<a href={appUrl(`/api/cases/${caseId}/files/${source.fileId}#page=${source.page}`)} target="_blank" rel="noreferrer">打开文件 <ArrowUpRight size={12}/></a></p>;
  if (!page) return <div className="source-loading" role="status"><LoaderCircle size={16} className="spin"/>读取原始记录</div>;
  return <div className="source-page">
    <a className="source-file" href={appUrl(page.fileUrl)} target="_blank" rel="noreferrer">{page.name} · 第 {page.page} 页 <ArrowUpRight size={13}/></a>
    {page.imageUrl ? <a href={appUrl(page.imageUrl)} target="_blank" rel="noreferrer" aria-label={`放大 ${page.name} 第 ${page.page} 页原图`}><img className="source-image" src={appUrl(page.imageUrl)} alt={`${page.name} 第 ${page.page} 页原图`} loading="lazy"/></a> : <pre className="source-text">{page.text || '这一页没有可提取的文字，请打开原文件查看。'}</pre>}
  </div>;
}

