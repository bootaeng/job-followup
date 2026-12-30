// 채용 공고 수집 스크립트 (Node 20+, 외부 패키지 없음)
// - 공기업: 공공데이터포털 "공공기관 채용정보 조회서비스" (ALIO)  → 환경변수 DATA_GO_KR_KEY
// - 사기업·은행: 사람인 공식 Open API                              → 환경변수 SARAMIN_KEY
// 결과는 data/jobs.json 에 저장됩니다. 키가 없는 출처는 건너뜁니다.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'jobs.json');

const DATA_GO_KR_KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const SARAMIN_KEY = (process.env.SARAMIN_KEY || '').trim();

const KEEP_CLOSED_DAYS = 14; // 마감 후 이 기간이 지나면 목록에서 제거
const BANK_RE = /은행|뱅크|금융|증권|보험|생명|화재|카드|캐피탈|저축|신용보증|자산운용|투자|농협|수협|신협|새마을금고/;

// ---------- 공통 유틸 ----------

const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// '20261230' | '2026-12-30' | '2026.12.30' → '2026-12-30'
function normDate(v) {
  if (v == null) return null;
  const m = String(v).match(/(\d{4})\D?(\d{2})\D?(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// 'www.x.kr' 처럼 프로토콜이 빠진 주소 보정
function normUrl(u) {
  const v = String(u || '').trim();
  if (/^https?:\/\//i.test(v)) return v;
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(v) ? `http://${v}` : '';
}

function tsToDate(ts) {
  const n = Number(ts);
  if (!n) return null;
  return new Date(n * 1000 + 9 * 3600e3).toISOString().slice(0, 10);
}

// 고용형태 분류. 대상이 아니면 null (계약직·무기계약직 등은 제외)
// regular=정규직, intern_hire=채용형 인턴, intern_exp=체험형 인턴, intern=인턴
export function classifyType(title, typeNames) {
  const t = `${title || ''}`;
  const names = `${typeNames || ''}`;
  const all = `${t} ${names}`;
  if (/전공의|레지던트/.test(t)) return null; // 병원 수련의 '인턴'은 대상이 아님
  if (/채용형|전환형|채용연계|채용전제|정규직\s*전환/.test(all) && /인턴/.test(all)) return 'intern_hire';
  if (/체험형/.test(all)) return 'intern_exp';
  if (/인턴/.test(names)) return 'intern';
  // '비정규직'에 들어 있는 '정규직' 글자에 속지 않도록 먼저 지운다
  const hasRegular = /정규직/.test(names.replace(/비정규직/g, ''));
  if (/인턴/.test(t) && !hasRegular) return 'intern';
  if (hasRegular) return 'regular';
  return null;
}

// IT·전산직을 뽑는 공고인지: 직무 분류(NCS '정보통신', 사람인 'IT개발·데이터') 또는 제목으로 판단
const IT_FIELD_RE = /정보통신|IT개발|데이터/;
const IT_TITLE_RE =
  /전산|정보화|정보보호|정보보안|정보기술|정보시스템|소프트웨어|데이터|인공지능|디지털|클라우드|개발자|프로그래머|네트워크|사이버|(^|[^A-Za-z])(IT|ICT|AI|SW|DX)(?![A-Za-z])/i;
export const isIT = (j) => IT_FIELD_RE.test(j.field || '') || IT_TITLE_RE.test(j.title || '');

async function getJson(url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      return JSON.parse(text);
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

// ---------- 공기업 (ALIO) ----------

async function fetchAlio() {
  const jobs = [];
  const rows = 100;
  const key = encodeURIComponent(decodeURIComponent(DATA_GO_KR_KEY)); // 인코딩/디코딩 키 모두 허용
  for (let page = 1; page <= 30; page++) {
    const url =
      `https://apis.data.go.kr/1051000/recruitment/list?serviceKey=${key}` +
      `&resultType=json&ongoingYn=Y&numOfRows=${rows}&pageNo=${page}`;
    const data = await getJson(url);
    if (data.OpenAPI_ServiceResponse) {
      throw new Error('인증 오류: ' + JSON.stringify(data.OpenAPI_ServiceResponse.cmmMsgHeader));
    }
    const list = Array.isArray(data.result) ? data.result : [];
    for (const r of list) {
      const typeNames = r.hireTypeNmLst || '';
      const title = r.recrutPbancTtl || '';
      const type = classifyType(title, typeNames);
      if (!type) continue;
      const sn = r.recrutPblntSn;
      jobs.push({
        id: `alio-${sn}`,
        source: 'alio',
        sector: /은행/.test(r.instNm || '') ? 'bank' : 'public', // 기업·산업·수출입은행 등
        type,
        company: r.instNm || '',
        title,
        url: `https://job.alio.go.kr/recruitview.do?idx=${sn}`, // 공고 상세 (srcUrl 은 기관 첫 화면인 경우가 많음)
        homepage: normUrl(r.srcUrl),
        start: normDate(r.pbancBgngYmd),
        end: normDate(r.pbancEndYmd),
        location: (r.workRgnNmLst || '').replace(/,/g, ', '),
        field: (r.ncsCdNmLst || '').replace(/,/g, ', '),
        career: r.recrutSeNm || '',
        headcount: r.recrutNope ?? null,
        process: (r.scrnprcdrMthdExpln || '').trim().slice(0, 300),
      });
    }
    const total = Number(data.totalCount || 0);
    if (list.length < rows || page * rows >= total) break;
  }
  return jobs;
}

// ---------- 사기업·은행 (사람인) ----------

async function saraminQuery(params, maxPages) {
  const out = [];
  const count = 110;
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({
      'access-key': SARAMIN_KEY,
      job_type: '1,4,11', // 정규직, 인턴직, 인턴직(정규직 전환가능)
      sr: 'directhire',
      sort: 'pd',
      count: String(count),
      start: String(page),
      ...params,
    });
    const data = await getJson(`https://oapi.saramin.co.kr/job-search?${qs}`, {
      Accept: 'application/json',
    });
    if (data.code) throw new Error(`사람인 오류 ${data.code}: ${data.message}`);
    const list = data.jobs?.job || [];
    out.push(...list);
    if (list.length < count) break;
  }
  return out;
}

function mapSaramin(j) {
  const pos = j.position || {};
  const typeCodes = String(pos['job-type']?.code ?? '').split(',').map((s) => s.trim());
  const typeNames = pos['job-type']?.name || '';
  const title = pos.title || '';
  let type = classifyType(title, typeNames);
  if (typeCodes.includes('11')) type = 'intern_hire';
  if (!type) return null;
  const company = j.company?.detail?.name || '';
  const closeCode = String(j['close-type']?.code ?? '1');
  return {
    id: `saramin-${j.id}`,
    source: 'saramin',
    sector: BANK_RE.test(company) ? 'bank' : 'private',
    type,
    company,
    title,
    url: j.url,
    start: tsToDate(j['opening-timestamp'] || j['posting-timestamp']),
    end: closeCode === '1' ? tsToDate(j['expiration-timestamp']) : null,
    closeNote: closeCode === '1' ? '' : j['close-type']?.name || '상시',
    location: (pos.location?.name || '').replace(/&gt;/g, '>').replace(/,/g, ', '),
    field: pos['job-mid-code']?.name || '',
    career: pos['experience-level']?.name || '',
  };
}

async function fetchSaramin() {
  const open = await saraminQuery({ bbs_gb: '1' }, 8); // 공채속보 (주요 기업 공채)
  const finance = [
    ...(await saraminQuery({ keywords: '은행' }, 2)),
    ...(await saraminQuery({ keywords: '금융 공채' }, 1)),
  ];
  const jobs = [];
  const push = (list, bankOnly) => {
    for (const j of list) {
      if (String(j.active) === '0') continue;
      const m = mapSaramin(j);
      if (!m) continue;
      if (bankOnly && m.sector !== 'bank') continue; // 키워드 검색 결과는 실제 금융권 회사만
      jobs.push(m);
    }
  };
  push(open, false);
  push(finance, true);
  return jobs;
}

// ---------- 병합·저장 ----------

async function main() {
  const today = todayKST();
  let prev = { jobs: [] };
  try {
    prev = JSON.parse(await readFile(OUT, 'utf8'));
  } catch {}
  const prevJobs = prev.sample ? [] : prev.jobs || [];
  const prevById = new Map(prevJobs.map((j) => [j.id, j]));

  const sources = {};
  const fresh = [];
  for (const [name, key, fn] of [
    ['alio', DATA_GO_KR_KEY, fetchAlio],
    ['saramin', SARAMIN_KEY, fetchSaramin],
  ]) {
    if (!key) {
      sources[name] = { ok: false, skipped: true, note: 'API 키 없음 (건너뜀)' };
      console.log(`[${name}] 키가 없어 건너뜁니다.`);
      continue;
    }
    try {
      const jobs = await fn();
      fresh.push(...jobs);
      sources[name] = { ok: true, count: jobs.length };
      console.log(`[${name}] ${jobs.length}건 수집`);
    } catch (e) {
      sources[name] = { ok: false, note: String(e.message || e).slice(0, 200) };
      console.error(`[${name}] 실패: ${e.message}`);
    }
  }

  if (!Object.values(sources).some((s) => s.ok)) {
    console.error('수집에 성공한 출처가 없어 기존 data/jobs.json 을 그대로 둡니다.');
    process.exit(prev.sample ? 0 : 1);
  }

  const byId = new Map();
  for (const j of fresh) {
    byId.set(j.id, { ...j, firstSeen: prevById.get(j.id)?.firstSeen || today, gone: false });
  }
  // 이번에 안 잡힌 기존 공고: 수집 실패한 출처면 그대로 유지, 성공한 출처면 '내려감' 표시
  for (const j of prevJobs) {
    if (byId.has(j.id)) continue;
    byId.set(j.id, sources[j.source]?.ok ? { ...j, gone: true } : j);
  }

  const cutoff = addDays(today, -KEEP_CLOSED_DAYS);
  const jobs = [...byId.values()]
    .filter(isIT)
    .filter((j) => {
      if (j.end) return j.end >= cutoff;
      return !j.gone; // 상시채용은 출처에서 내려가면 제거
    })
    .sort((a, b) => (a.end || '9999').localeCompare(b.end || '9999'));

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(
    OUT,
    JSON.stringify({ updatedAt: new Date().toISOString(), sources, jobs }, null, 1) + '\n',
  );
  console.log(`저장 완료: ${jobs.length}건 → data/jobs.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
