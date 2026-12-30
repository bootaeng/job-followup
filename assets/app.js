'use strict';

const SECTOR = { public: '공기업', research: '정출연', large: '대기업', mid: '중견 이하', bank: '은행·금융' };
const SECTOR_S = { public: '공기업', research: '정출연', large: '대기업', mid: '중견이하', bank: '은행' }; // 달력 칸용 짧은 이름
// 출처 API에 기업 규모가 없어 주요 그룹 이름으로 대기업을 추정한다. 틀리면 '내 지원 현황'에서 바꿀 수 있다.
const LARGE_RE =
  /^(삼성|에스케이|엘지|현대|기아|롯데|한화|포스코|지에스|신세계|이마트|스타벅스|씨제이|한진|대한항공|아시아나|케이티|카카오|네이버|쿠팡|두산|효성|코오롱|금호|아모레퍼시픽|셀트리온|하림|미래에셋|넥슨|넷마블|엔씨소프트|농심|오뚜기|KCC|HMM|POSCO|NAVER|HDC|(SK|LG|HD|GS|CJ|KT|LS|LX|DL|DB|OCI|S-OIL|KT&G)(?![A-Z]))/i;
const cleanName = (s) => String(s || '').replace(/\(주\)|㈜|\(유\)|주식회사|재단법인|\(재\)/g, '').trim();
const fixSector = (j) =>
  j.sector === 'private' ? { ...j, sector: LARGE_RE.test(cleanName(j.company)) ? 'large' : 'mid' } : j;
const TYPE = { regular: '정규직', intern_hire: '채용형 인턴', intern_exp: '체험형 인턴', intern: '인턴', contract: '계약직', unknown: '형태 확인 필요' };
const STAGES = ['관심', '서류 지원', '서류 합격', '필기·인적성', '1차 면접', '2차 면접', '최종 합격', '불합격'];
const K_TRACK = 'ch.track.v1';
const K_MANUAL = 'ch.manual.v1';

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const state = {
  jobs: [],
  track: load(K_TRACK, {}), // id → { stage, memo, events: [{ date, label }], job, updated }
  manual: load(K_MANUAL, []).map(fixSector),
  sector: new Set(Object.keys(SECTOR)),
  type: new Set(Object.keys(TYPE)),
};

// 예전 형식(다음 일정 1개)을 일정 목록으로 변환
function migrate(track) {
  for (const t of Object.values(track)) {
    if (!Array.isArray(t.events)) t.events = t.nextDate ? [{ date: t.nextDate, label: t.nextLabel || t.stage }] : [];
    if (t.job) t.job = fixSector(t.job);
    delete t.nextDate;
    delete t.nextLabel;
  }
  return track;
}
migrate(state.track);

const newTrack = (job) => ({ stage: STAGES[0], memo: '', events: [], job, updated: today() });

// ---------- 날짜 ----------

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const diffDays = (ymd) => Math.round((Date.parse(ymd + 'T00:00:00') - Date.parse(today() + 'T00:00:00')) / 864e5);
const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : '');

function dday(job) {
  if (!job.end) return { text: job.closeNote || '상시', cls: 'end', closed: !!job.gone };
  const n = diffDays(job.end);
  if (n < 0) return { text: '마감', cls: 'end', closed: true };
  if (n === 0) return { text: '오늘 마감', cls: 'urgent', closed: false };
  return { text: `D-${n}`, cls: n <= 3 ? 'urgent' : n <= 7 ? 'soon' : '', closed: false };
}
const isNew = (job) => job.firstSeen && diffDays(job.firstSeen) >= -3;

// ---------- 공고 탭 ----------

function allJobs() {
  return [...state.manual, ...state.jobs];
}

function renderList() {
  const q = $('#q').value.trim().toLowerCase();
  const openOnly = $('#f-open').checked;
  const newOnly = $('#f-new').checked;
  const sort = $('#sort').value;

  const showUnsure = $('#f-unsure').checked;
  const unsureN = state.jobs.filter((j) => j.unsure).length;
  $('#n-unsure').textContent = unsureN;

  let list = allJobs().filter((j) => {
    if (j.unsure && !showUnsure) return false;
    if (!state.sector.has(j.sector) || !state.type.has(j.type)) return false;
    if (openOnly && dday(j).closed) return false;
    if (newOnly && !isNew(j)) return false;
    if (q && !`${j.company} ${j.title} ${j.field || ''} ${j.location || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const far = '9999-99-99';
  if (sort === 'deadline') {
    // 진행 중인 공고를 마감 임박순으로, 마감된 공고는 뒤로
    list.sort((a, b) => dday(a).closed - dday(b).closed || (a.end || far).localeCompare(b.end || far));
  } else if (sort === 'new') {
    list.sort((a, b) => (b.firstSeen || b.start || '').localeCompare(a.firstSeen || a.start || ''));
  } else {
    list.sort((a, b) => a.company.localeCompare(b.company, 'ko'));
  }

  $('#jobs').innerHTML = list.map(jobCard).join('');
  $('#empty').hidden = list.length > 0;
  $('#cnt-list').textContent = allJobs().filter((j) => !dday(j).closed && !j.unsure).length;
  $('#cnt-mine').textContent = Object.keys(state.track).length || '';
  $('#meta').textContent = `${list.length}건 표시`;
}

function jobCard(j) {
  const d = dday(j);
  const on = !!state.track[j.id];
  const url = safeUrl(j.url);
  const period = j.start || j.end ? `${md(j.start)} ~ ${j.end ? md(j.end) : j.closeNote || '상시'}` : '';
  const info = [period, j.location, j.career, j.headcount ? `${j.headcount}명` : '', j.field]
    .filter(Boolean)
    .map(esc)
    .join(' · ');
  return `<li class="card${d.closed ? ' closed' : ''}">
    <div>
      <div class="tags">
        <span class="tag ${esc(j.sector)}">${esc(SECTOR[j.sector] || j.sector)}</span>
        <span class="tag type">${esc(TYPE[j.type] || j.type)}</span>
        ${isNew(j) && !d.closed ? '<span class="tag new">NEW</span>' : ''}
        ${j.unsure ? '<span class="tag type">IT 직무 확인 필요</span>' : ''}
        ${j.source === 'manual' ? '<span class="tag type">직접 추가</span>' : ''}
      </div>
      <div class="co">${esc(j.company)}</div>
      <div class="ti">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(j.title)} ↗</a>` : esc(j.title)}</div>
      <div class="info">${info}</div>
      ${j.steps?.length ? `<div class="proc"><b>예정 일정:</b> ${j.steps.map((s) => `${md(s.date)} ${esc(s.label)}`).join(' · ')}</div>` : ''}
      ${j.process ? `<div class="proc">전형: ${esc(j.process)}</div>` : ''}
      ${safeUrl(j.homepage) ? `<div class="proc"><a href="${esc(j.homepage)}" target="_blank" rel="noopener noreferrer">기관 채용 페이지 ↗</a></div>` : ''}
    </div>
    <div class="side">
      <span class="dday ${d.cls}">${esc(d.text)}</span>
      <button class="btn follow${on ? ' on' : ''}" data-follow="${esc(j.id)}" aria-pressed="${on}">${on ? '★ 팔로우 중' : '☆ 팔로우'}</button>
      ${j.source === 'manual' ? `<button class="link" data-del-manual="${esc(j.id)}">삭제</button>` : ''}
    </div>
  </li>`;
}

function toggleFollow(id) {
  if (state.track[id]) {
    const t = state.track[id];
    const touched = t.stage !== STAGES[0] || t.memo || t.events.length;
    if (touched && !confirm('기록한 단계·메모가 함께 지워집니다. 팔로우를 해제할까요?')) return;
    delete state.track[id];
  } else {
    const job = allJobs().find((j) => j.id === id);
    if (!job) return;
    state.track[id] = newTrack(job);
  }
  save(K_TRACK, state.track);
  render();
}

// ---------- 내 지원 현황 탭 ----------

function trackedItems() {
  // 수집 데이터가 갱신됐으면 저장해 둔 공고 정보도 최신으로 맞춘다
  const byId = new Map(allJobs().map((j) => [j.id, j]));
  return Object.entries(state.track).map(([id, t]) => {
    const job = byId.get(id) || t.job;
    return { id, ...t, job: t.sector ? { ...job, sector: t.sector } : job };
  });
}

// 서류 마감일(자동) + 직접 등록한 전형 일정
function allEvents(items) {
  const out = [];
  for (const i of items) {
    if (i.job.end) out.push({ date: i.job.end, label: '서류 마감', auto: true, i });
    // 공고 글에서 자동으로 읽은 예정 일정 (같은 날 직접 등록한 일정이 있으면 생략)
    for (const s of i.job.steps || []) {
      if (!i.events.some((e) => e.date === s.date)) out.push({ date: s.date, label: `${s.label} (예정)`, est: true, i });
    }
    i.events.forEach((e, idx) => out.push({ date: e.date, label: e.label, idx, i }));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// 기업명 옆에 작게 붙는 전형 표시 (색은 기업 분류를 따른다)
function evStep(e) {
  if (e.auto) return '서류';
  if (/발표|결과|합격/.test(e.label)) return '발표';
  if (/면접/.test(e.label)) return '면접';
  if (/필기|인적성|시험|NCS|코딩|검사/i.test(e.label)) return '필기';
  if (/서류|접수|지원|자소서|마감/.test(e.label)) return '서류';
  return '기타';
}

function renderMine() {
  const items = trackedItems();

  $('#mine-empty').hidden = items.length > 0;
  $('#summary').innerHTML = STAGES.map(
    (s) => `<div class="stat"><b>${items.filter((i) => i.stage === s).length}</b><span>${esc(s)}</span></div>`,
  ).join('');

  // 이미 지원한 공고의 서류 마감일과 불합격한 공고의 일정은 여기서 뺀다 (달력에는 남는다)
  const upcoming = allEvents(items).filter(
    (e) => diffDays(e.date) >= 0 && e.i.stage !== '불합격' && (!e.auto || e.i.stage === STAGES[0]),
  );
  $('#schedule').innerHTML = upcoming.length
    ? upcoming
        .map((e) => {
          const n = diffDays(e.date);
          return `<li><span class="when">${md(e.date)} <span class="dday ${n <= 3 ? 'urgent' : n <= 7 ? 'soon' : ''}">${n === 0 ? '오늘' : 'D-' + n}</span></span>
            <span><b>${esc(e.i.job.company)}</b> · ${esc(e.label)}</span></li>`;
        })
        .join('')
    : '<li class="none">예정된 일정이 없습니다.</li>';

  $('#board').innerHTML = STAGES.map((s) => {
    const group = items.filter((i) => i.stage === s);
    if (!group.length) return '';
    return `<div class="stage-h">${esc(s)} <span class="pill">${group.length}</span></div>
      <ul class="cards">${group.map(trackCard).join('')}</ul>`;
  }).join('');
}

function trackCard(i) {
  const j = i.job;
  const d = dday(j);
  const url = safeUrl(j.url);
  return `<li class="card track" data-id="${esc(i.id)}">
    <div>
      <div class="tags">
        <span class="tag ${esc(j.sector)}">${esc(SECTOR[j.sector] || '')}</span>
        <span class="tag type">${esc(TYPE[j.type] || '')}</span>
        <span class="dday ${d.cls}">${esc(d.text)}</span>
      </div>
      <div class="co">${esc(j.company)}</div>
      <div class="ti">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(j.title)} ↗</a>` : esc(j.title)}</div>
      ${j.process ? `<div class="proc">전형: ${esc(j.process)}</div>` : ''}
      <div class="ctrl">
        <select data-f="stage" aria-label="진행 단계">${STAGES.map((s) => `<option${s === i.stage ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select data-f="sector" aria-label="기업 분류">${Object.entries(SECTOR).map(([v, n]) => `<option value="${v}"${v === j.sector ? ' selected' : ''}>${n}</option>`).join('')}</select>
      </div>
      <div class="ev-list">${(j.steps || []).map((s) => `<span class="ev ${esc(j.sector)}">${md(s.date)} ${esc(s.label)} (예정)</span>`).join('')}${i.events
        .map((e, idx) => ({ ...e, idx }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => `<span class="ev ${esc(i.job.sector)}">${md(e.date)} ${esc(e.label)} <button data-del-ev="${e.idx}" data-ev-id="${esc(i.id)}" aria-label="${esc(e.label)} 일정 삭제">×</button></span>`)
        .join('')}</div>
      <form class="ev-add" data-ev-form="${esc(i.id)}">
        <input type="date" name="date" required aria-label="일정 날짜">
        <input type="text" name="label" list="ev-labels" required placeholder="전형 일정 (예: 필기시험, 1차 면접)" aria-label="일정 내용">
        <button class="btn">일정 추가</button>
      </form>
      <textarea data-f="memo" placeholder="메모 (자소서 문항, 준비할 것 등)" aria-label="메모">${esc(i.memo)}</textarea>
      <div class="foot-row"><span class="info">수정 ${esc(md(i.updated))}</span><button class="link" data-follow="${esc(i.id)}">팔로우 해제</button></div>
    </div>
  </li>`;
}

// ---------- 달력 탭 ----------

const cal = { month: today().slice(0, 7), day: today() };
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function renderCal() {
  const items = trackedItems();
  const byDate = new Map();
  for (const e of allEvents(items)) byDate.set(e.date, [...(byDate.get(e.date) || []), e]);

  const [y, m] = cal.month.split('-').map(Number);
  $('#cal-title').textContent = `${y}년 ${m}월`;
  const lead = new Date(y, m - 1, 1).getDay();
  const weeks = Math.ceil((lead + new Date(y, m, 0).getDate()) / 7);
  let html = '';
  for (let n = 0; n < weeks * 7; n++) {
    const d = new Date(y, m - 1, 1 - lead + n);
    const ymd = ymdOf(d);
    const evs = byDate.get(ymd) || [];
    const cls = ['day', d.getMonth() !== m - 1 && 'out', ymd === today() && 'today', ymd === cal.day && 'sel', d.getDay() === 0 && 'sun', d.getDay() === 6 && 'sat'];
    html += `<button class="${cls.filter(Boolean).join(' ')}" data-day="${ymd}" aria-pressed="${ymd === cal.day}" aria-label="${d.getMonth() + 1}월 ${d.getDate()}일, 일정 ${evs.length}개">
      <span class="num">${d.getDate()}</span>
      ${evs.slice(0, 3).map((e) => `<span class="ev ${esc(e.i.job.sector)}${e.i.stage === '불합격' ? ' off' : ''}" title="${esc(e.i.job.company)} · ${esc(e.label)}"><span class="nm">${esc(cleanName(e.i.job.company))}</span><small class="step">${SECTOR_S[e.i.job.sector] || ''}<wbr>·${evStep(e)}</small></span>`).join('')}
      ${evs.length > 3 ? `<span class="more">+${evs.length - 3}개</span>` : ''}
    </button>`;
  }
  $('#cal-grid').innerHTML = html;

  const evs = byDate.get(cal.day) || [];
  $('#day-title').textContent = `${md(cal.day)} 일정`;
  $('#day-events').innerHTML = evs.length
    ? evs
        .map((e) => `<li><span class="ev ${esc(e.i.job.sector)}">${esc(e.label)}</span>
          <span><b>${esc(e.i.job.company)}</b> <small class="step-l ${esc(e.i.job.sector)}">${esc(SECTOR[e.i.job.sector] || '')}</small> · ${esc(e.i.job.title)} <span class="info">(${esc(e.i.stage)})</span></span>
          ${e.auto || e.est ? '' : `<button class="link" data-del-ev="${e.idx}" data-ev-id="${esc(e.i.id)}">삭제</button>`}</li>`)
        .join('')
    : '<li class="none">이 날은 일정이 없습니다.</li>';

  const sel = $('#form-event select');
  const keep = sel.value;
  sel.innerHTML = items.map((i) => `<option value="${esc(i.id)}">${esc(i.job.company)} · ${esc(i.job.title)}</option>`).join('');
  if (items.some((i) => i.id === keep)) sel.value = keep;
  $('#form-event').hidden = !items.length;
  $('#cal-hint').hidden = items.length > 0;
}

function moveMonth(n) {
  const [y, m] = cal.month.split('-').map(Number);
  cal.month = ymdOf(new Date(y, m - 1 + n, 1)).slice(0, 7);
  cal.day = cal.month === today().slice(0, 7) ? today() : cal.month + '-01';
  renderCal();
}

function addEvent(id, date, label) {
  const t = state.track[id];
  if (!t || !date || !label.trim()) return;
  t.events.push({ date, label: label.trim() });
  t.updated = today();
  save(K_TRACK, state.track);
  render();
}

// ---------- 공통 ----------

function render() {
  renderList();
  renderMine();
  renderCal();
}

function showView(name) {
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', b.dataset.view === name);
  for (const v of ['list', 'cal', 'mine']) $('#view-' + v).hidden = name !== v;
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}

function bind() {
  for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => showView(b.dataset.view));

  for (const [sel, set] of [['#f-sector', state.sector], ['#f-type', state.type]]) {
    $(sel).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = b.dataset.v;
      set.has(v) ? set.delete(v) : set.add(v);
      b.setAttribute('aria-pressed', set.has(v));
      renderList();
    });
  }
  for (const id of ['#q', '#f-open', '#f-new', '#f-unsure', '#sort']) $(id).addEventListener('input', renderList);

  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-follow]');
    if (f) return toggleFollow(f.dataset.follow);
    const day = e.target.closest('[data-day]');
    if (day) {
      cal.day = day.dataset.day;
      cal.month = cal.day.slice(0, 7);
      renderCal();
      return $(`[data-day="${cal.day}"]`)?.focus();
    }
    const ev = e.target.closest('[data-del-ev]');
    if (ev) {
      const t = state.track[ev.dataset.evId];
      if (!t || !confirm('이 일정을 삭제할까요?')) return;
      t.events.splice(Number(ev.dataset.delEv), 1);
      save(K_TRACK, state.track);
      return render();
    }
    const del = e.target.closest('[data-del-manual]');
    if (del && confirm('직접 추가한 공고를 삭제할까요?')) {
      state.manual = state.manual.filter((j) => j.id !== del.dataset.delManual);
      save(K_MANUAL, state.manual);
      render();
    }
  });

  // 단계·일정·메모 수정: 입력 중 포커스를 잃지 않도록 저장만 하고, 단계가 바뀔 때만 다시 그린다
  $('#board').addEventListener('change', (e) => {
    const el = e.target.closest('[data-f]');
    const card = e.target.closest('[data-id]');
    if (!el || !card) return;
    const t = state.track[card.dataset.id];
    if (!t) return;
    t[el.dataset.f] = el.value;
    t.updated = today();
    save(K_TRACK, state.track);
    renderMine();
    renderCal();
  });

  $('#board').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    addEvent(f.dataset.evForm, f.elements.date.value, f.elements.label.value);
  });
  $('#form-event').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    addEvent(f.elements.id.value, cal.day, f.elements.label.value);
    f.elements.label.value = '';
  });
  $('#cal-prev').addEventListener('click', () => moveMonth(-1));
  $('#cal-next').addEventListener('click', () => moveMonth(1));
  $('#cal-today').addEventListener('click', () => {
    cal.day = today();
    cal.month = cal.day.slice(0, 7);
    renderCal();
  });

  const dlg = $('#dlg-add');
  $('#btn-add').addEventListener('click', () => dlg.showModal());
  $('#btn-add-cancel').addEventListener('click', () => dlg.close());
  $('#form-add').addEventListener('submit', (e) => {
    const fd = Object.fromEntries(new FormData(e.target));
    const job = {
      id: 'manual-' + Date.now().toString(36),
      source: 'manual',
      sector: fd.sector,
      type: fd.type,
      company: fd.company.trim(),
      title: fd.title.trim(),
      url: safeUrl(fd.url.trim()),
      start: fd.start || null,
      end: fd.end || null,
      firstSeen: today(),
    };
    state.manual.unshift(job);
    save(K_MANUAL, state.manual);
    state.track[job.id] = newTrack(job);
    save(K_TRACK, state.track);
    e.target.reset();
    render();
  });

  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ track: state.track, manual: state.manual }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `채용팔로우업-백업-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#btn-import').addEventListener('click', () => $('#file-import').click());
  $('#file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data.track !== 'object') throw new Error('형식 오류');
      if (!confirm('현재 브라우저의 지원 현황을 백업 파일 내용으로 덮어씁니다. 계속할까요?')) return;
      state.track = migrate(data.track || {});
      state.manual = Array.isArray(data.manual) ? data.manual.map(fixSector) : [];
      save(K_TRACK, state.track);
      save(K_MANUAL, state.manual);
      render();
    } catch {
      alert('백업 파일을 읽지 못했습니다.');
    }
  });
}

async function init() {
  bind();
  showView(['cal', 'mine'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'list');
  const notice = $('#notice');
  try {
    const res = await fetch('data/jobs.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    state.jobs = (data.jobs || []).map(fixSector);
    if (data.sample) {
      notice.textContent = '지금 보이는 공고는 화면 확인용 예시 데이터입니다. API 키를 등록하면 실제 공고로 바뀝니다. (README 참고)';
      notice.hidden = false;
    } else {
      const label = (k) => ({ alio: '공기업', nst: '출연연' })[k] || '사기업·은행';
      const failed = Object.entries(data.sources || {}).filter(([, s]) => !s.ok && !s.skipped).map(([k]) => label(k));
      const waiting = Object.entries(data.sources || {}).filter(([, s]) => s.skipped).map(([k]) => label(k));
      const at = new Date(data.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      notice.textContent = `IT·전산직을 뽑는 공고만 모읍니다 · 마지막 수집: ${at}` + (failed.length ? ` · 수집 실패: ${failed.join(', ')}` : '') + (waiting.length ? ` · ${waiting.join(', ')} 공고는 연동 준비 중` : '');
      notice.hidden = false;
    }
  } catch {
    notice.textContent = '공고 데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.';
    notice.hidden = false;
  }
  render();
}

init();
