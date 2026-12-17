// Resolve document locations without guessing which file or page a value came from.
export function sourceRefs(point, files) {
  const candidates = Array.isArray(point.sourceRefs) ? point.sourceRefs : files.flatMap(file => {
    const start = point.source?.indexOf(file.name) ?? -1;
    if (start < 0) return [];
    const end = Math.min(...files.filter(f => f.id !== file.id).map(f => point.source.indexOf(f.name, start + file.name.length)).filter(i => i >= 0), point.source.length);
    const page = point.source.slice(start + file.name.length, end).match(/第\s*(\d+)\s*页/);
    return page ? [{ fileId: file.id, page: Number(page[1]) }] : [];
  });
  return candidates.filter((ref, index) => {
    const file = files.find(f => f.id === ref.fileId);
    return file && Number.isInteger(ref.page) && ref.page > 0
      && [...(file.pages || []), ...(file.images || [])].some(p => p.page === ref.page)
      && candidates.findIndex(r => r.fileId === ref.fileId && r.page === ref.page) === index;
  }).map(({ fileId, page }) => ({ fileId, page }));
}

const normalize = value => value.replace(/[\s\u00ad\u200b]/g, '').replace(/[–—−]/g, '-');
export function referenceRange(range, metric, files) {
  if (!range || range.unit !== metric.unit) return null;
  if ((range.lower !== null && !Number.isFinite(range.lower)) || (range.upper !== null && !Number.isFinite(range.upper))) return null;
  if (range.lower === null && range.upper === null) return null;
  if (range.lower !== null && range.upper !== null && range.lower > range.upper) return null;
  const refs = sourceRefs(range, files);
  if (!refs.length || !range.original?.trim()) return null;
  const quoteVerified = refs.some(ref => {
    const file = files.find(f => f.id === ref.fileId);
    const text = file?.pages?.find(p => p.page === ref.page)?.text || '';
    return normalize(text).includes(normalize(range.original));
  });
  const imageSource = refs.some(ref => files.find(f=>f.id===ref.fileId)?.images?.some(p=>p.page===ref.page));
  if (!quoteVerified && !imageSource) return null;
  return { ...range, sourceRefs: refs, quoteVerified };
}

export function withEvidence(analysis, files) {
  if (!analysis) return null;
  return { ...analysis,
    metrics: analysis.metrics.map(metric => ({ ...metric, points: metric.points.map(point => ({ ...point,
      sourceRefs: sourceRefs(point, files),
      referenceRange: referenceRange(point.referenceRange, metric, files)
    })) }))
  };
}
