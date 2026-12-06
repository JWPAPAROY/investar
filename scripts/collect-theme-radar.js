/**
 * 테마 레이더 — 해외 성장 → 국내 수집 (2026-12-05) — backend/themeRadar.js 설명 참고
 *
 *   node scripts/collect-theme-radar.js --pool --out=DIR                     후보 목록 갱신(위키데이터, 실패한 분류는 저장된 목록 유지)
 *   node scripts/collect-theme-radar.js --views --poolfile=FILE --out=DIR [--deadline=분]
 *                                                                            영어 위키 월간 조회수(위키미디어 API 한도 안, 러너 1개, 이어 받기)
 *   node scripts/collect-theme-radar.js --build --dir=DIR [--dry] [--last=YYYYMM]            신호·국내 검색어·네이버·과거 비율 → macro_snapshot 'theme_radar'
 *
 * 워크플로: .github/workflows/theme-radar.yml (매달 5일 — 지난달 조회수가 확정된 뒤)
 * 필요한 시크릿: SUPABASE_URL, SUPABASE_ANON_KEY, NAVER_API_ID, NAVER_API_SECRET (네이버 데이터랩 = ncloud NAVER API HUB 키)
 */
try { require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') }); } catch { /* 러너의 수집 단계는 npm ci 없이 돈다 — 환경변수는 워크플로가 넣는다 */ }
const fs = require('fs'), path = require('path');
const R = require('../backend/themeRadar');

const arg = k => { const a = process.argv.find(x => x === `--${k}` || x.startsWith(`--${k}=`)); return a ? (a.includes('=') ? a.slice(k.length + 3) : true) : null; };
const UA = { 'User-Agent': 'investar-theme-radar/1.0 (https://investar-xi.vercel.app; monthly research collector)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const POOL_FILE = path.resolve(__dirname, '../data/theme-radar-pool.json');
const KEEP_MONTHS = 12;      // 화면 목록: 신호 시작이 최근 12개월 안
const SERIES_MONTHS = 18;    // 화면 작은 그래프 길이

// 지난달(UTC) — 위키 월간 조회수는 그 달이 끝나야 확정
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7).replace('-', ''); };

async function pool(out) {
  const pl = JSON.parse(fs.readFileSync(POOL_FILE, 'utf8'));   // { title: { qid, cls[] } }
  const thisYear = new Date().getUTCFullYear(); let fail = 0;
  for (const [k, q] of Object.entries(R.CLASSES)) {
    const yrs = R.BY_YEAR.includes(k) ? Array.from({ length: thisYear - 2015 + 1 }, (_, i) => 2015 + i) : [null];
    for (const y of yrs) {
      if (y && y < thisYear - 1) continue;   // 지난 해들은 저장된 목록으로 충분(새로 생기는 문서는 주로 올해·작년 출시분)
      const date = y ? `?item wdt:P571|wdt:P577 ?d . FILTER(YEAR(?d) = ${y})` : `OPTIONAL { ?item wdt:P571|wdt:P577 ?d } FILTER(!BOUND(?d) || YEAR(?d) >= 2015)`;
      const sparql = `SELECT DISTINCT ?item ?a WHERE { ?item wdt:P31 wd:${q} . ?a schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . ${date} }`;
      let ok = false;
      for (let t = 0; t < 3 && !ok; t++) {
        const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(sparql), { headers: { ...UA, Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(80000) }).catch(() => null);
        if (!r || !r.ok) { await sleep(15000 * (t + 1)); continue; }
        // 본문을 받다 끊기면(undici 'terminated') r.json() 이 던진다 — 2026-12-06 후보 갱신 단계 전체가 이걸로 죽었다
        const body = await r.json().catch(e => { console.log(`  ${k} ${y || ''} 응답 끊김(${e.message}) — 다시 시도`); return null; });
        if (!body) { await sleep(15000 * (t + 1)); continue; }
        for (const b of body.results.bindings) {
          const ti = decodeURIComponent(b.a.value.split('/wiki/')[1]).replace(/_/g, ' ');
          (pl[ti] ||= { qid: b.item.value.split('/').pop(), cls: [] }); if (!pl[ti].cls.includes(k)) pl[ti].cls.push(k);
        }
        ok = true;
      }
      if (!ok) { fail++; console.log(`${k} ${y || ''} 실패 — 저장된 목록 유지`); }
      await sleep(1500);
    }
  }
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'pool.json'), JSON.stringify(pl));
  console.log('후보', Object.keys(pl).length, '실패 분류', fail);
}

// 러너 1개가 위키미디어 한도 안(요청 간격 1.1초 이상, 429 면 늦춤)에서 받는다. 러너를 여러 개 띄워 IP 한도를 나누지 말 것 —
// 2026-12-05 러너 20개로 받다가 GitHub 계정이 제한됐다. 1.4만 건 ≈ 4.5시간.
// 이어 받기: out 에 같은 달 파일이 있으면 받은 문서는 건너뛴다(워크플로가 actions/cache 로 보존). --deadline=분 이 지나면 저장하고 끝낸다.
async function views(shard, shards, poolFile, out, deadlineMin) {
  const pl = JSON.parse(fs.readFileSync(poolFile || POOL_FILE, 'utf8'));
  const last = lastMonth(), titles = Object.keys(pl).sort().filter((_, i) => i % shards === shard);
  const lastDay = String(new Date(Date.UTC(+last.slice(0, 4), +last.slice(4), 0)).getUTCDate()).padStart(2, '0');
  const file = path.join(out, `views-${shard}.json`), metaFile = path.join(out, `views-${shard}.month`);
  // .month 에 '-full' 표시 — 끝 날짜 버그로 받은 캐시(표시 없음)는 이어 받지 않고 버린다
  const res = fs.existsSync(file) && fs.existsSync(metaFile) && fs.readFileSync(metaFile, 'utf8').trim() === `${last}-full` ?JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const todo = titles.filter(t => !res[t]), stopAt = deadlineMin ? Date.now() + deadlineMin * 60000 : Infinity;
  console.log(`${last}: 받아 둔 것 ${titles.length - todo.length}, 남은 것 ${todo.length}`);
  const save = () => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(file, JSON.stringify(res)); fs.writeFileSync(metaFile, `${last}-full`); };
  let next = 0, pace = 1100, fail = 0, n = 0;
  async function get(u) {
    for (let i = 0; i < 8; i++) {
      const now = Date.now(); if (next > now) await sleep(next - now); next = Date.now() + pace;
      const r = await fetch(u, { headers: UA }).catch(() => null);
      if (r && r.ok) return r.json();
      if (r && r.status === 404) return null;
      if (r && r.status === 429) { pace = Math.min(pace * 1.3, 5000); await sleep((+(r.headers.get('retry-after') || 30) + 1) * 1000); continue; }
      await sleep(5000 * (i + 1));
    }
    throw new Error('fail');
  }
  for (const t of todo) {
    if (Date.now() > stopAt) { console.log('시간 한도 — 여기까지 저장하고 다음 실행에서 이어 받는다'); break; }
    try {
      // 끝 날짜는 그 달 마지막 날이어야 한다 — `${last}0100` 이면 마지막 달이 1일 하루치만 온다(2026-12-05 첫 실행에서 11월이 1/30로 들어감)
      const j = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.replace(/ /g, '_'))}/monthly/2015070100/${last}${lastDay}00`);
      const o = {}; for (const it of j?.items || []) o[it.timestamp.slice(0, 6)] = it.views; res[t] = o;
    } catch { fail++; }
    if (++n % 500 === 0) { save(); console.log(`  ${n}/${todo.length} (간격 ${Math.round(pace)}ms, 실패 ${fail})`); }
  }
  save();
  console.log(`조각 ${shard}: ${titles.filter(t => res[t]).length}/${titles.length}, 이번 실패 ${fail}`);
}

async function wikidata(qids) {
  const W = {};
  for (let i = 0; i < qids.length; i += 50) {
    let j = null;
    for (let t = 0; t < 5 && !j; t++) {
      const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${qids.slice(i, i + 50).join('|')}&props=claims|labels|aliases|sitelinks|descriptions&languages=ko|en&sitefilter=kowiki`, { headers: UA }).catch(() => null);
      if (r && r.ok) j = await r.json().catch(() => null); else await sleep(10000 * (t + 1));
    }
    if (!j) throw new Error('위키데이터 실패');
    for (const [q, e] of Object.entries(j.entities || {})) {
      const ids = p => (e.claims?.[p] || []).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
      W[q] = { kr: ids('P495').includes(R.KR_QID) || ids('P17').includes(R.KR_QID), label: e.labels?.ko?.value || null, aliases: (e.aliases?.ko || []).map(a => a.value).slice(0, 3), kowiki: e.sitelinks?.kowiki?.title || null,
        desc: e.descriptions?.en?.value || '', p31: ids('P31') };
    }
    await sleep(800);
  }
  return W;
}

const monthEnd = last => `${last.slice(0, 4)}-${last.slice(4)}-${String(new Date(Date.UTC(+last.slice(0, 4), +last.slice(4), 0)).getUTCDate()).padStart(2, '0')}`;
// 네이버 한 요청: groups = { 이름: [검색어…] } (최대 4개) + 기준 그룹(유튜브) → { 이름: { YYYYMM: 값 } }
async function naverReq(groups, last) {
  const id = process.env.NAVER_API_ID, secret = process.env.NAVER_API_SECRET;
  if (!id || !secret) throw new Error('NAVER_API_ID / NAVER_API_SECRET 없음');
  const body = { startDate: '2016-01-01', endDate: monthEnd(last), timeUnit: 'month', keywordGroups: [...Object.entries(groups).map(([g, kws]) => ({ groupName: g, keywords: kws })), { groupName: 'ref', keywords: [R.KR_RULE.REF] }] };
  let j = null;
  for (let t = 0; t < 5 && !j; t++) {
    const r = await fetch('https://naverapihub.apigw.ntruss.com/search-trend/v1/search', { method: 'POST', headers: { 'X-NCP-APIGW-API-KEY-ID': id, 'X-NCP-APIGW-API-KEY': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (r && r.ok) j = await r.json(); else { if (r && (r.status === 401 || r.status === 403)) throw new Error(`네이버 인증 실패 ${r.status}`); await sleep(5000 * (t + 1)); }
  }
  if (!j) throw new Error('네이버 실패: ' + Object.values(groups).flat().join(','));
  const out = {}; for (const g of Object.keys(groups)) { const k = {}; for (const p of j.results.find(x => x.title === g)?.data || []) k[p.period.slice(0, 7).replace('-', '')] = p.ratio; out[g] = k; }
  await sleep(100);
  return out;
}
async function naver(items, last) {
  const N = {}; let n = 0;
  for (const it of items) { N[it.t] = (await naverReq({ t: it.kws }, last)).t; if (++n % 200 === 0) console.log('네이버', n, '/', items.length); }
  return N;
}

// ── 검색어 보완 (2026-12-06) ─────────────────────────────────────────────────
// ① 한국어 이름이 없는 대상: AI 가 한국에서 실제 쓰는 이름(공식 한국어 제목·흔한 음역)을 내고, 네이버 검색량이 있는 것만 검색어에 넣는다
// ② 영어 제목이 일반 단어(Replaced, Big Walk, Iron Lung…)면 다른 뜻 검색이 섞인다 → 영어 검색어를 빼고, 남는 게 없으면 '검색어 모호'(비율 계산에서 뺀다)
// 결과는 macro_snapshot 'theme_radar_ai'(내부, 화면 API 가 내보내지 않음)에 제목별로 저장해 다음 달엔 새 대상만 묻는다
// ③ 불법 공유·성인·도박 사이트는 대상에서 뺀다(위키데이터 분류 '그림자 도서관' 또는 영어 설명)
const SHADOW_LIB = 'Q21040941';
const JUNK_DESC = /pira(cy|te)|unauthori[sz]ed|illegal (stream|download|copies)|torrent|warez|shadow library|pornograph|adult (web)?site|sex(ual)? (video|content)|gambling|casino|bookmaker|sports ?betting|betting (site|platform|company|exchange)/i;  // 도박: 2026-12-07 1win("Online sports bookmaker and crypto gambling platform")이 기업으로 맨 위에 떴다
const hasKo = w => /[가-힣]/.test(w);
const AI_V = 2;   // 질문을 바꾸면 올린다 — 옛 답은 다시 묻는다
// AI 의 '일반 단어' 판정은 두 단어 이하 제목에만 쓴다(긴 제목까지 일반어로 보는 오판이 있었다: A Plague Tale: Requiem)
const shortTitle = t => t.replace(/\s*\([^)]*\)\s*/g, ' ').trim().split(/\s+/).length <= 2;
async function aiKorean(list, apiKey, models = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) {
  const prompt = `For each English Wikipedia subject below, answer two questions. Do not guess.
"ko": Korean names that Korean people actually use to search for this exact subject on Naver: the official Korean title or the established Korean transliteration (e.g. "Valheim" -> ["발헤임"], "Qwen" -> ["큐원"]). At most 2. Use [] if there is no established Korean name or you are not sure. Never translate the meaning of words and never output ordinary Korean words.
"generic": true if the title without the parenthetical is also an ordinary English word or common phrase that people search for other meanings (e.g. "Replaced", "Big Walk", "Iron Lung", "Jawn", "6-7", "Stage Tour"); false for a distinctive name (e.g. "Valheim", "BeReal", "Qwen").
"junk": true if it is a piracy / unauthorized streaming or download site, an adult/pornographic site, or an online gambling / casino / sports-betting site or company; otherwise false.
Return {"items": [{"i": index, "ko": [...], "generic": true|false, "junk": true|false}]}.
Subjects:
${list.map((x, i) => `${i}. ${x.t} — ${x.desc || ''}`).join('\n')}`;
  const errs = [];
  for (const model of models) {
    if (errs.length) await sleep(8000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }), signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) { errs.push(`${model} ${r.status}`); continue; }
      const j = await r.json();
      const out = {};
      for (const o of JSON.parse(j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '{}').items || []) {
        const x = list[o.i]; if (!x) continue;
        out[x.t] = { v: AI_V, ko: [...new Set((o.ko || []).filter(w => typeof w === 'string' && hasKo(w) && w.trim().length >= 2).map(w => w.trim()))].slice(0, 2), generic: !!o.generic, junk: !!o.junk, model };
      }
      return out;
    } catch (e) { errs.push(`${model} ${String(e.message).slice(0, 50)}`); }
  }
  console.log('AI 실패:', errs.join(' / '));
  return null;
}
async function improveKeywords(items, last, sb) {
  const KEY = process.env.GEMINI_API_KEY;
  let cache = {};
  if (sb) { const { data } = await sb.from('macro_snapshot').select('data').eq('id', 'theme_radar_ai').maybeSingle(); cache = data?.data || {}; }
  const need = items.filter(it => cache[it.t]?.v !== AI_V && it.kws.some(w => !hasKo(w)));
  console.log('AI 검색어: 저장된 것', Object.keys(cache).length, '새로 물을 것', need.length);
  if (KEY) for (let i = 0; i < need.length; i += 40) {
    const r = await aiKorean(need.slice(i, i + 40), KEY); if (!r) break;
    Object.assign(cache, r); await sleep(4000);
  }
  // 네이버로 확인: 아직 확인 안 한 AI 한국어 이름을 4개씩. 검색량이 한 달이라도 있으면 채택
  const toCheck = []; for (const it of items) for (const w of cache[it.t]?.ko || []) if (!(cache[it.t].ok || {})[w] && (cache[it.t].ok || {})[w] !== false) toCheck.push([it.t, w]);
  for (let i = 0; i < toCheck.length; i += 4) {
    const part = toCheck.slice(i, i + 4); const res = await naverReq(Object.fromEntries(part.map(([, w], j) => [`c${j}`, [w]])), last);
    part.forEach(([t, w], j) => { (cache[t].ok ||= {})[w] = Object.values(res[`c${j}`]).some(v => v > 0); });
  }
  console.log('AI 한국어 이름 확인', toCheck.length, '채택', toCheck.filter(([t, w]) => cache[t].ok[w]).length);
  let added = 0, dropped = 0, amb = 0, junk = 0;
  for (let i = items.length - 1; i >= 0; i--) if (cache[items[i].t]?.junk) { items.splice(i, 1); junk++; }
  for (const it of items) {
    const c = cache[it.t]; if (!c) continue;
    const ko = (c.ko || []).filter(w => c.ok?.[w] && !it.kws.includes(w));
    if (ko.length) { it.kws = [...ko, ...it.kws].slice(0, R.KR_RULE.MAX_KW || 8); it.aiKo = ko; if (!it.ko) it.ko = ko[0]; added++; }
    if (c.generic && shortTitle(it.t)) {
      const kept = it.kws.filter(hasKo);
      if (kept.length) { if (kept.length < it.kws.length) dropped++; it.kws = kept; } else { it.amb = true; amb++; }
    }
  }
  console.log('검색어: 한국어 이름 보충', added, '일반어 영어 검색어 뺌', dropped, '검색어 모호', amb, 'AI 판정 불법·성인·도박 사이트 제외', junk);
  if (sb) { const { error } = await sb.from('macro_snapshot').upsert([{ id: 'theme_radar_ai', data: cache, updated_at: new Date().toISOString() }]); if (error) console.log('AI 캐시 저장 실패', error.message); }
}

async function build(dir, dry) {
  const pl = fs.existsSync(path.join(dir, 'radar-pool', 'pool.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'radar-pool', 'pool.json'), 'utf8')) : JSON.parse(fs.readFileSync(POOL_FILE, 'utf8'));
  const V = {};
  for (const d of fs.readdirSync(dir)) { const p = path.join(dir, d); if (!fs.statSync(p).isDirectory()) continue; for (const f of fs.readdirSync(p)) if (/^views-\d+\.json$/.test(f)) Object.assign(V, JSON.parse(fs.readFileSync(path.join(p, f), 'utf8'))); }
  const nPool = Object.keys(pl).length, nViews = Object.keys(V).length;
  console.log('후보', nPool, '조회수 받음', nViews);
  if (nViews < nPool * 0.9) throw new Error('조회수가 후보의 90% 미만 — 저장하지 않는다');

  // --last=YYYYMM: 그 달까지만 쓴다(그 뒤 달은 무시). 2026-12-05 첫 실행은 11월이 1일치만 와서 10월까지로 만들었다
  const last = arg('last') || lastMonth(), MONTHS = R.monthsTo(last), NM = MONTHS.filter(m => m >= '201601');
  const cand = [];
  for (const [t, p] of Object.entries(pl)) {
    if (!V[t]) continue;
    const e = R.episodes(V[t], MONTHS); const sig = e.starts.filter(m => m >= R.SIG_FROM);
    if (sig.length) cand.push({ t, qid: p.qid, cls: p.cls, sig, on: e.on, info: e.info });
  }
  const W = await wikidata([...new Set(cand.map(c => c.qid))]);
  const items = []; let junk = 0;
  for (const c of cand) {
    const w = W[c.qid] || {};
    if (w.kr || /korea/i.test(c.t)) continue;
    if ((w.p31 || []).includes(SHADOW_LIB) || JUNK_DESC.test(w.desc || '')) { junk++; continue; }
    const kws = R.keywords(c.t, w); if (!kws.length) continue;
    items.push({ ...c, grp: R.groupOf(c.cls), kws, desc: w.desc, ko: w.kowiki ? w.kowiki.replace(/\s*\([^)]*\)\s*/g, ' ').trim() : (w.label || null) });
  }
  console.log('신호 대상', items.length, '신호', items.reduce((s, x) => s + x.sig.length, 0), '불법 공유·성인·도박 사이트 제외', junk);
  const sb = process.env.SUPABASE_URL ? require('@supabase/supabase-js').createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY) : null;
  await improveKeywords(items, last, sb);
  const N = await naver(items.filter(it => !it.amb), last);

  // 과거 비율 — 6개월이 지난 신호만. 대상별 평균의 평균(LAG_VERDICT 와 같은 가중)
  const H = R.KR_RULE.H, matured = addM => addM <= last;
  const acc = {}; const add = (g, key, v) => { ((acc[g] ||= {})[key] ||= []).push(v); };
  for (const it of items) {
    if (it.amb) continue;   // 검색어 모호 — 국내 검색량을 믿을 수 없다
    const k = N[it.t]; const onIdx = new Set(it.on.map(m => MONTHS.indexOf(m)));
    const sv = it.sig.filter(m => matured(R.addMonths(m, H))).map(m => ({ f: R.rise(k, NM, m, H), b: R.rise(k, NM, m, H, true) })).filter(x => x.f != null && x.b != null);
    const quiet = MONTHS.filter(m => m >= R.SIG_FROM && matured(R.addMonths(m, H)) && ![...Array(2 * R.KR_RULE.QUIET + 1)].some((_, d) => onIdx.has(MONTHS.indexOf(m) + d - R.KR_RULE.QUIET)));
    const qv = quiet.map(m => R.rise(k, NM, m, H)).filter(x => x != null);
    if (!sv.length || !qv.length) continue;
    const f = sv.filter(x => x.f).length / sv.length, b = sv.filter(x => x.b).length / sv.length, q = qv.filter(Boolean).length / qv.length;
    for (const g of ['all', it.grp]) { add(g, 'f', f); add(g, 'b', b); add(g, 'q', q); add(g, 'n', sv.length); }
  }
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length, pct = x => Math.round(x * 1000) / 10;
  const rates = Object.fromEntries(Object.entries(acc).map(([g, a]) => [g, { targets: a.f.length, signals: a.n.reduce((s, x) => s + x, 0), follow: pct(avg(a.f)), lead: pct(avg(a.b)), quiet: pct(avg(a.q)) }]));

  // 화면 목록: 신호 시작이 최근 12개월
  const from = R.addMonths(last, -(KEEP_MONTHS - 1)), sMonths = MONTHS.slice(-SERIES_MONTHS);
  const list = [];
  for (const it of items) for (const s of it.sig.filter(m => m >= from)) {
    const elapsed = R.monthDiff(s, last), en = sMonths.map(m => V[it.t][m] || 0);
    if (it.amb) { list.push({ t: it.t, ko: it.ko, grp: it.grp, sig: s, elapsed, ...it.info[s], status: 'ambiguous', kws: it.kws, en, kr: null }); continue; }
    const k = N[it.t]; const so = R.riseSoFar(k, NM, s); const pre = R.rise(k, NM, s, H, true);
    const status = pre ? 'kr_first' : so ? 'arrived' : elapsed >= H ? 'not_arrived' : 'pending';
    list.push({ t: it.t, ko: it.ko, grp: it.grp, sig: s, elapsed, ...it.info[s], status, arrivedAfter: so || null, krBefore: pre ? -pre : null,
      kws: it.kws, aiKo: it.aiKo || undefined, en, kr: sMonths.map(m => Math.round((k[m] || 0) * 1000) / 1000) });
  }
  const order = { pending: 0, not_arrived: 1, arrived: 2, kr_first: 3, ambiguous: 4 };
  list.sort((a, b) => order[a.status] - order[b.status] || b.sig.localeCompare(a.sig) || b.L - a.L);
  const snap = { asOf: last, months: sMonths, rates, items: list, pool: nPool, h: H };
  console.log('과거 비율', JSON.stringify(rates));
  console.log('목록', list.length, JSON.stringify(list.reduce((o, x) => (o[x.status] = (o[x.status] || 0) + 1, o), {})));
  if (dry) { fs.writeFileSync(path.join(dir, 'theme_radar.json'), JSON.stringify(snap)); return; }
  const { error } = await sb.from('macro_snapshot').upsert([{ id: 'theme_radar', data: snap, updated_at: new Date().toISOString() }]);
  if (error) throw new Error('저장 실패: ' + error.message);
  console.log('저장 theme_radar');
}

(async () => {
  if (arg('pool')) await pool(arg('out') || 'out');
  else if (arg('views')) await views(+arg('shard') || 0, +arg('shards') || 1, arg('poolfile'), arg('out') || 'out', +arg('deadline') || 0);
  else if (arg('build')) await build(arg('dir'), !!arg('dry'));
  else console.log('사용법은 파일 머리말');
})().catch(e => { console.error(e.message); process.exit(1); });
