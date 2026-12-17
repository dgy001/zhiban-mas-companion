import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { recordBundle, recordCoverage, validDate } from './records.mjs';

const encode = value => JSON.stringify(value ?? null);
const hash = value => createHash('sha256').update(value).digest('hex');

// Original case files remain a recovery copy. SQLite holds queryable records,
// their exact sources, and the original extraction separately from corrections.
export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const filename = path.join(dataDir, 'records.sqlite');
  const db = new DatabaseSync(filename);
  fs.chmodSync(filename, 0o600);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT, updated_at TEXT,
      content_hash TEXT NOT NULL, snapshot_json TEXT NOT NULL, indexed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      id TEXT NOT NULL, name TEXT NOT NULL, original_path TEXT, content_hash TEXT,
      page_count INTEGER NOT NULL, completed_chunks INTEGER NOT NULL, total_chunks INTEGER NOT NULL,
      status TEXT NOT NULL, metadata_json TEXT NOT NULL, PRIMARY KEY(case_id,id)
    );
    CREATE TABLE IF NOT EXISTS pages (
      case_id TEXT NOT NULL, file_id TEXT NOT NULL, page INTEGER NOT NULL,
      text TEXT NOT NULL, image_path TEXT, review_status TEXT NOT NULL, review_json TEXT NOT NULL,
      PRIMARY KEY(case_id,file_id,page),
      FOREIGN KEY(case_id,file_id) REFERENCES documents(case_id,id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS extractions (
      case_id TEXT NOT NULL, file_id TEXT NOT NULL, chunk_key TEXT NOT NULL,
      completed_at TEXT, model TEXT, reviewed INTEGER NOT NULL, raw_json TEXT NOT NULL,
      PRIMARY KEY(case_id,file_id,chunk_key),
      FOREIGN KEY(case_id,file_id) REFERENCES documents(case_id,id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS observations (
      case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, id TEXT NOT NULL,
      metric TEXT NOT NULL, label TEXT NOT NULL, observed_date TEXT, recorded_date TEXT NOT NULL,
      value REAL NOT NULL, unit TEXT NOT NULL, original TEXT NOT NULL,
      reference_json TEXT NOT NULL, data_json TEXT NOT NULL, PRIMARY KEY(case_id,id)
    );
    CREATE INDEX IF NOT EXISTS observations_trend ON observations(case_id,metric,unit,observed_date);
    CREATE TABLE IF NOT EXISTS observation_sources (
      case_id TEXT NOT NULL, observation_id TEXT NOT NULL, file_id TEXT NOT NULL, page INTEGER NOT NULL,
      PRIMARY KEY(case_id,observation_id,file_id,page),
      FOREIGN KEY(case_id,observation_id) REFERENCES observations(case_id,id) ON DELETE CASCADE,
      FOREIGN KEY(case_id,file_id,page) REFERENCES pages(case_id,file_id,page)
    );
    CREATE TABLE IF NOT EXISTS records (
      case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, ordinal INTEGER NOT NULL, recorded_date TEXT,
      data_json TEXT NOT NULL, PRIMARY KEY(case_id,kind,ordinal)
    );
    CREATE INDEX IF NOT EXISTS records_timeline ON records(case_id,kind,recorded_date);
    PRAGMA user_version=1;
  `);
  const statements = new Map();
  const sql = text => {
    if (!statements.has(text)) statements.set(text, db.prepare(text));
    return statements.get(text);
  };
  function importCase(c) {
    const snapshot = encode(c), digest = hash(snapshot);
    if (sql('SELECT content_hash FROM cases WHERE id=?').get(c.id)?.content_hash === digest) return false;
    const bundle = recordBundle(c), coverage = new Map(recordCoverage(c).map(x => [x.fileId,x]));
    db.exec('BEGIN IMMEDIATE');
    try {
      sql(`INSERT INTO cases VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,updated_at=excluded.updated_at,content_hash=excluded.content_hash,
        snapshot_json=excluded.snapshot_json,indexed_at=excluded.indexed_at`).run(
          c.id,c.name || c.files[0]?.name?.replace(/\.[^.]+$/,'') || '未命名病例',
          c.createdAt || null,c.updatedAt || null,digest,snapshot,new Date().toISOString());
      sql('DELETE FROM observations WHERE case_id=?').run(c.id);
      sql('DELETE FROM records WHERE case_id=?').run(c.id);
      sql('DELETE FROM documents WHERE case_id=?').run(c.id);
      for (const file of c.files) {
        const cov = coverage.get(file.id);
        const { extractions, pages, images, ...metadata } = file;
        sql('INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.id,file.id,file.name,
          file.path || null,file.hash || null,cov.pages,cov.completed,cov.total,cov.status,encode(metadata));
        const reviews = Object.values(extractions || {}).flatMap(x => x.pageReview || []);
        const numbers = new Set([...(pages || []).map(x => x.page),...(images || []).map(x => x.page)]);
        for (const page of numbers) {
          const review = reviews.filter(x => x.page === page);
          const status = review.some(x => x.status === 'needs_help') ? 'needs_help' : review.at(-1)?.status || 'pending';
          sql('INSERT INTO pages VALUES (?,?,?,?,?,?,?)').run(c.id,file.id,page,
            (pages || []).find(x => x.page === page)?.text || '',
            (images || []).find(x => x.page === page)?.path || null,status,encode(review));
        }
        for (const [key,value] of Object.entries(extractions || {})) {
          sql('INSERT INTO extractions VALUES (?,?,?,?,?,?,?)').run(c.id,file.id,key,
            value.completedAt || null,value.model || null,value.reviewed ? 1 : 0,encode(value));
        }
      }
      for (const o of bundle.observations) {
        sql('INSERT INTO observations VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(c.id,o.observationId,
          o.key,o.label,validDate(o.date) ? o.date : null,o.date,o.value,o.unit,o.original,
          encode(o.referenceRange),encode(o));
        for (const ref of o.sourceRefs || []) {
          sql('INSERT OR IGNORE INTO observation_sources VALUES (?,?,?,?)').run(c.id,o.observationId,ref.fileId,ref.page);
        }
      }
      for (const [kind,items] of Object.entries({...bundle,observations:[],
        notes:c.notes || [],corrections:c.corrections || [],chat:c.chat || [],analysisHistory:c.analysisHistory || []})) {
        items.forEach((item,i) => sql('INSERT INTO records VALUES (?,?,?,?,?)').run(
          c.id,kind,i,item.date || item.asOf || item.createdAt || null,encode(item)));
      }
      db.exec('COMMIT');
      return true;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function readBundle(caseId) {
    const result = {observations:[],medications:[],events:[],facts:[],issues:[],narratives:[],pageReview:[],sourceReviews:[]};
    result.observations = sql('SELECT data_json FROM observations WHERE case_id=? ORDER BY observed_date IS NULL,observed_date,id').all(caseId).map(r => JSON.parse(r.data_json));
    for (const row of sql('SELECT kind,data_json FROM records WHERE case_id=? ORDER BY ordinal').all(caseId)) {
      if (row.kind in result && row.kind !== 'observations') result[row.kind].push(JSON.parse(row.data_json));
    }
    return result;
  }
  function stats(caseId) {
    const count = table => sql(`SELECT COUNT(*) AS n FROM ${table}${caseId ? ' WHERE case_id=?' : ''}`).get(...(caseId ? [caseId] : [])).n;
    const where = caseId ? ' WHERE case_id=?' : '', args = caseId ? [caseId] : [];
    const counts = sql(`SELECT status,COUNT(*) AS n FROM documents${where} GROUP BY status`).all(...args);
    return {documents:count('documents'),pages:count('pages'),extractions:count('extractions'),observations:count('observations'),
      complete:counts.find(x => x.status==='complete')?.n || 0,
      pending:counts.filter(x => x.status!=='complete').reduce((n,x) => n+x.n,0)};
  }
  return {filename,importCase,readBundle,stats,
    readCase:id => {const row=sql('SELECT snapshot_json FROM cases WHERE id=?').get(id);return row ? JSON.parse(row.snapshot_json) : null;},
    trends:(caseId,metric,unit) => sql('SELECT data_json FROM observations WHERE case_id=? AND metric=? AND unit=? ORDER BY observed_date IS NULL,observed_date,id').all(caseId,metric,unit).map(r=>JSON.parse(r.data_json)),
    close:() => db.close()};
}
