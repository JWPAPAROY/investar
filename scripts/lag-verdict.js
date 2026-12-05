/**
 * lag-verdict.js — 해외 성장 신호 → 국내 검색 증가 판정 (LAG_VERDICT.md, research 브랜치 전용)
 *
 *   node scripts/lag-verdict.js --pool      후보 목록(위키데이터) — data/lag/pool.json (이어받기)
 *   node scripts/lag-verdict.js --jobs      조회수 수집 작업 목록 → research/wiki-jobs.json (러너용, 이미 받은 것 제외)
 *   node scripts/lag-verdict.js --merge=DIR 러너 결과(artifact 폴더) → data/lag/views.json
 *   node scripts/lag-verdict.js --events    신호·제외·국내 검색어 → data/lag/events.json
 *   node scripts/lag-verdict.js --naver     네이버 월간 검색량 → data/lag/naver.json (이어받기)
 *   node scripts/lag-verdict.js --base      평상시 달만으로 순열 분포 → 우연 폭, 검정력 조건 (실제 결과 안 봄)
 *   node scripts/lag-verdict.js --judge     1회 판정 → data/lag/judged.json (있으면 거부)
 */
const fs = require('fs'), path = require('path');

// ── 상수 (LAG_VERDICT.md 와 같아야 한다) ─────────────────────────────
const C = {
  MIN: 15000, FAST: 3, FAST_EACH: 2, SLOW: 2.5, FLOOR: 1000, EPISODE_GAP: 6,
  SIG_FROM: '201701', SIG_TO: '202506',
  KR: 'Q884', MAX_KW: 8, SHORT_EN: 7,
  REF: '유튜브', K_FLOOR: 0.01, RISE: 3, BASE_LEN: 6,
  H_MAIN: 6, H_ALT: 12, QUIET: 6,
  D_MIN: 0.10, P_MAX: 0.01, LEAD_MIN: 0.05, BLOCKS: [['201701', '201812'], ['201901', '202012'], ['202101', '202212'], ['202301', '202506']], BLOCKS_NEED: 3,
  PERM_N: 2000, SEED: 20261205, Z: 2.58,
  CLASSES: {
    website: 'Q35127', mobile_app: 'Q620615', online_service: 'Q19967801', chatbot: 'Q870780', llm: 'Q115305900', software: 'Q7397',
    web_app: 'Q189210', sns: 'Q3220391', video_game: 'Q7889', internet_meme: 'Q2927074', business: 'Q4830453', company: 'Q783794',
    dish: 'Q746549', food: 'Q2095', drink: 'Q40050',
    viral_video: 'Q1030329', internet_phenomenon: 'Q6056014', slang: 'Q8102', neologism: 'Q130989', dessert: 'Q182940', snack: 'Q749316', subculture: 'Q264965',
  },
  BY_YEAR: ['video_game', 'business', 'company', 'software'],
  GROUP: { game: ['video_game'], tech: ['website', 'mobile_app', 'online_service', 'chatbot', 'llm', 'software', 'web_app', 'sns'], company: ['business', 'company'],
    culture: ['internet_meme', 'dish', 'food', 'drink', 'viral_video', 'internet_phenomenon', 'slang', 'neologism', 'dessert', 'snack', 'subculture'] },
};
// ────────────────────────────────────────────────────────────────

const D = path.resolve(__dirname, '../data/lag'); fs.mkdirSync(D, { recursive: true });
const P = f => path.join(D, f);
const load = (f, d) => fs.existsSync(P(f)) ? JSON.parse(fs.readFileSync(P(f), 'utf8')) : d;
const save = (f, o) => fs.writeFileSync(P(f), JSON.stringify(o));
const UA = { 'User-Agent': 'investar-theme-radar/0.1 (personal research script)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MONTHS = []; for (let y = 2015; y <= 2025; y++) for (let m = 1; m <= 12; m++) if (y > 2015 || m >= 7) MONTHS.push(`${y}${String(m).padStart(2, '0')}`);
const arg = n => { const a = process.argv.find(x => x === `--${n}` || x.startsWith(`--${n}=`)); return a ? (a.split('=')[1] ?? true) : null; };

function episodes(v) {
  const a = MONTHS.map(m => v[m] || 0);
  const mean = (i, j) => { let s = 0; for (let k = i; k <= j; k++) s += a[k]; return s / (j - i + 1); };
  const L = i => mean(i - 2, i);
  const on = [];
  for (let i = 14; i < a.length; i++) {
    const l = L(i); if (l < C.MIN) continue;
    const b6 = Math.max(C.FLOOR, mean(i - 8, i - 6)), b12 = Math.max(C.FLOOR, mean(i - 14, i - 12));
    if ((l >= C.FAST * b6 && Math.min(a[i], a[i - 1], a[i - 2]) >= C.FAST_EACH * b6) || (l >= C.SLOW * b12 && l >= L(i - 3) && L(i - 3) >= L(i - 6))) on.push(i);
  }
  const starts = on.filter((i, j) => j === 0 || i - on[j - 1] >= C.EPISODE_GAP).map(i => MONTHS[i]);
  return { on: on.map(i => MONTHS[i]), starts };
}

async function pool() {
  const pl = load('pool.json', {}); const done = load('pool-done.json', {});
  for (const [k, q] of Object.entries(C.CLASSES)) {
    const yrs = C.BY_YEAR.includes(k) ? Array.from({ length: 11 }, (_, i) => 2015 + i) : [null];
    for (const y of yrs) {
      const key = `${k}|${y}`; if (done[key]) continue;
      const date = y ? `?item wdt:P571|wdt:P577 ?d . FILTER(YEAR(?d) = ${y})` : `OPTIONAL { ?item wdt:P571|wdt:P577 ?d } FILTER(!BOUND(?d) || YEAR(?d) >= 2015)`;
      const sparql = `SELECT DISTINCT ?item ?a WHERE { ?item wdt:P31 wd:${q} . ?a schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . ${date} }`;
      let ok = false;
      for (let t = 0; t < 4 && !ok; t++) {
        const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(sparql), { headers: { ...UA, Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(80000) }).catch(() => null);
        if (!r || !r.ok) { console.log(key, '재시도', r && r.status); await sleep(20000 * (t + 1)); continue; }
        for (const b of (await r.json()).results.bindings) {
          const ti = decodeURIComponent(b.a.value.split('/wiki/')[1]).replace(/_/g, ' ');
          (pl[ti] ||= { qid: b.item.value.split('/').pop(), cls: [] }); if (!pl[ti].cls.includes(k)) pl[ti].cls.push(k);
        }
        ok = true;
      }
      if (!ok) throw new Error(`${key} 실패 — 다시 실행하면 이어받는다`);
      done[key] = true; save('pool.json', pl); save('pool-done.json', done); await sleep(2000);
    }
    console.log(k, Object.values(pl).filter(p => p.cls.includes(k)).length);
  }
  console.log('후보 전체', Object.keys(pl).length);
}

function jobs() {
  const pl = load('pool.json', {}), V = load('views.json', {});
  const todo = Object.keys(pl).filter(t => !V[t]).map(t => ({ k: 'pool:' + t, lang: 'en', t, red: 0 }));
  fs.writeFileSync(path.resolve(__dirname, '../research/wiki-jobs.json'), JSON.stringify(todo));
  console.log('남은 조회수 작업', todo.length);
}

function merge(dir) {
  const V = load('views.json', {}); let n = 0, err = 0;
  for (const d of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, d))) {
    for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, d, f), 'utf8')))) {
      if (!k.startsWith('pool:')) continue; if (v.error) { err++; continue; } V[k.slice(5)] = v.v; n++;
    }
  }
  save('views.json', V); console.log('합침', n, '실패', err, '전체', Object.keys(V).length);
}

async function events() {
  const pl = load('pool.json', {}), V = load('views.json', {});
  const missing = Object.keys(pl).filter(t => !V[t]).length;
  if (missing) throw new Error(`조회수 없는 후보 ${missing}개 — 먼저 수집`);
  const cand = [];
  for (const [t, p] of Object.entries(pl)) {
    const e = episodes(V[t]); const sig = e.starts.filter(m => m >= C.SIG_FROM && m <= C.SIG_TO);
    if (sig.length) cand.push({ t, qid: p.qid, cls: p.cls, sig, on: e.on });
  }
  console.log('신호 있는 대상', cand.length, '신호', cand.reduce((s, c) => s + c.sig.length, 0));
  const W = load('wikidata.json', {});
  const need = [...new Set(cand.map(c => c.qid).filter(q => !W[q]))];
  for (let i = 0; i < need.length; i += 50) {
    const ids = need.slice(i, i + 50).join('|');
    let j = null;
    for (let t = 0; t < 5 && !j; t++) { const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${ids}&props=claims|labels|aliases|sitelinks&languages=ko&sitefilter=kowiki`, { headers: UA }).catch(() => null); if (r && r.ok) j = await r.json().catch(() => null); else await sleep(10000 * (t + 1)); }
    if (!j) throw new Error('위키데이터 실패');
    for (const [q, e] of Object.entries(j.entities || {})) {
      const ids = p => (e.claims?.[p] || []).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
      W[q] = { kr: ids('P495').includes(C.KR) || ids('P17').includes(C.KR), label: e.labels?.ko?.value || null, aliases: (e.aliases?.ko || []).map(a => a.value).slice(0, 3), kowiki: e.sitelinks?.kowiki?.title || null };
    }
    save('wikidata.json', W); await sleep(1000);
  }
  const strip = s => s.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const out = []; let exKr = 0, exKw = 0;
  for (const c of cand) {
    const w = W[c.qid] || {};
    if (w.kr || /korea/i.test(c.t)) { exKr++; continue; }
    const kw = [];
    if (w.kowiki) kw.push(strip(w.kowiki));
    if (w.label) kw.push(strip(w.label));
    for (const a of w.aliases || []) kw.push(strip(a));
    const en = strip(c.t); const generic = /\(/.test(c.t) && !/\s/.test(en) && en.length <= C.SHORT_EN;
    if (!generic) kw.push(en);
    const kws = [...new Set(kw.filter(k => k.length >= 2 && !/^\d+$/.test(k)))].slice(0, C.MAX_KW);
    if (!kws.length) { exKw++; continue; }
    const grp = Object.entries(C.GROUP).find(([, cl]) => c.cls.some(x => cl.includes(x)))?.[0] || 'other';
    out.push({ t: c.t, qid: c.qid, grp, kws, sig: c.sig, on: c.on });
  }
  save('events.json', out);
  console.log('제외: 국내발', exKr, '검색어 없음', exKw, '| 남은 대상', out.length, '신호', out.reduce((s, c) => s + c.sig.length, 0));
  const g = {}; for (const e of out) g[e.grp] = (g[e.grp] || 0) + 1; console.log('묶음별 대상', JSON.stringify(g));
}

async function naver() {
  const [id, secret] = fs.readFileSync(path.join(process.env.USERPROFILE || 'C:/Users/knoww', '.secrets/naver-datalab.txt'), 'utf8').trim().split(/\r?\n/);
  const E = load('events.json', []), N = load('naver.json', {});
  let n = 0;
  for (const e of E) {
    if (N[e.t]) continue;
    const body = { startDate: '2016-01-01', endDate: '2025-12-31', timeUnit: 'month', keywordGroups: [{ groupName: 't', keywords: e.kws }, { groupName: 'ref', keywords: [C.REF] }] };
    let j = null;
    for (let t = 0; t < 5 && !j; t++) {
      const r = await fetch('https://naverapihub.apigw.ntruss.com/search-trend/v1/search', { method: 'POST', headers: { 'X-NCP-APIGW-API-KEY-ID': id, 'X-NCP-APIGW-API-KEY': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      if (r && r.ok) j = await r.json(); else { console.log(e.t, r && r.status, r && (await r.text()).slice(0, 120)); await sleep(5000 * (t + 1)); }
    }
    if (!j) throw new Error('네이버 실패 — 다시 실행하면 이어받는다');
    const k = {}; for (const p of j.results.find(g => g.title === 't').data) k[p.period.slice(0, 7).replace('-', '')] = p.ratio;
    N[e.t] = k; n++;
    if (n % 50 === 0) { save('naver.json', N); console.log(n); }
    await sleep(120);
  }
  save('naver.json', N); console.log('네이버 끝', Object.keys(N).length);
}

// ── 판정 계산 ──
const NM = MONTHS.filter(m => m >= '201601');
function rose(k, t, H, backward) {
  const i = NM.indexOf(t); if (i < 0) return null;
  const val = j => k[NM[j]] || 0;
  if (!backward) {
    if (i - C.BASE_LEN < 0 || i + H >= NM.length) return null;
    let b = 0; for (let j = i - C.BASE_LEN; j < i; j++) b += val(j); const thr = Math.max(C.RISE * b / C.BASE_LEN, C.K_FLOOR);
    for (let j = i + 1; j <= i + H; j++) if (val(j) >= thr) return 1; return 0;
  }
  const s = i - H; if (s - C.BASE_LEN < 0) return null;
  let b = 0; for (let j = s - C.BASE_LEN; j < s; j++) b += val(j); const thr = Math.max(C.RISE * b / C.BASE_LEN, C.K_FLOOR);
  for (let j = s; j < i; j++) if (val(j) >= thr) return 1; return 0;
}
function units(H) {
  const E = load('events.json', []), N = load('naver.json', {});
  const sigMonths = MONTHS.filter(m => m >= C.SIG_FROM && m <= C.SIG_TO);
  const out = [];
  for (const e of E) {
    const k = N[e.t]; if (!k) continue;
    const onIdx = new Set(e.on.map(m => MONTHS.indexOf(m)));
    const quiet = sigMonths.filter(m => { const i = MONTHS.indexOf(m); for (let d = -C.QUIET; d <= C.QUIET; d++) if (onIdx.has(i + d)) return false; return true; });
    const qv = quiet.map(m => ({ m, f: rose(k, m, H), b: rose(k, m, H, true) })).filter(x => x.f != null);
    const sv = e.sig.map(m => ({ m, f: rose(k, m, H), b: rose(k, m, H, true) })).filter(x => x.f != null);
    if (!qv.length || !sv.length) continue;
    out.push({ t: e.t, grp: e.grp, sig: sv, quiet: qv, qRate: qv.reduce((s, x) => s + x.f, 0) / qv.length });
  }
  return out;
}
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
function stat(U, pick) { // pick(u) → 신호 달 목록(또는 그 대용), 대상별 평균의 평균 − 평상시
  const xs = U.map(u => { const s = pick(u); return s.length ? { f: avg(s.map(x => x.f)), q: u.qRate } : null; }).filter(Boolean);
  return { n: xs.length, sigRate: avg(xs.map(x => x.f)), quietRate: avg(xs.map(x => x.q)), D: avg(xs.map(x => x.f)) - avg(xs.map(x => x.q)) };
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function perm(U) {
  const r = rng(C.SEED), ds = [];
  for (let it = 0; it < C.PERM_N; it++) ds.push(stat(U, u => u.sig.map(() => u.quiet[Math.floor(r() * u.quiet.length)])).D);
  const m = avg(ds), sd = Math.sqrt(avg(ds.map(d => (d - m) ** 2)));
  return { ds, m, sd };
}
function base() {
  const U = units(C.H_MAIN);
  const { m, sd } = perm(U);
  const ok = C.Z * sd <= C.D_MIN;
  console.log(`대상 ${U.length}, 신호 ${U.reduce((s, u) => s + u.sig.length, 0)}, 평상시 달 ${U.reduce((s, u) => s + u.quiet.length, 0)}`);
  console.log(`순열 분포(평상시 달만): 평균 ${m.toFixed(4)}, 표준편차 ${sd.toFixed(4)}, 2.58×sd = ${(C.Z * sd).toFixed(4)} → 검정력 조건 ${ok ? '충족' : '미충족(판정 안 함)'}`);
  console.log(`평상시 국내 증가율(대상 평균) ${avg(U.map(u => u.qRate)).toFixed(3)}`);
  console.log(`\n문서에 붙일 표시: <!-- 기준시험 sd=${sd.toFixed(4)} power=${ok ? 'ok' : 'low'} -->`);
}
function judge() {
  if (fs.existsSync(P('judged.json'))) throw new Error('이미 판정함 — 다시 돌리지 않는다');
  const doc = fs.readFileSync(path.resolve(__dirname, '../LAG_VERDICT.md'), 'utf8');
  const mk = /<!-- 기준시험 sd=([\d.]+) power=(ok|low) -->/.exec(doc); if (!mk) throw new Error('문서에 기준시험 표시가 없다 — --base 먼저');
  const U = units(C.H_MAIN);
  const all = stat(U, u => u.sig); const { ds } = perm(U); const p = ds.filter(d => d >= all.D).length / ds.length;
  const fwd = avg(U.map(u => avg(u.sig.map(x => x.f)))), bwd = avg(U.filter(u => u.sig.some(x => x.b != null)).map(u => avg(u.sig.filter(x => x.b != null).map(x => x.b))));
  const blocks = C.BLOCKS.map(([a, b]) => { const s = stat(U, u => u.sig.filter(x => x.m >= a && x.m <= b)); return { a, b, ...s }; });
  const bPos = blocks.filter(b => b.n && b.D > 0).length;
  const cond = { d: all.D >= C.D_MIN, p: p < C.P_MAX, lead: fwd - bwd >= C.LEAD_MIN, blocks: bPos >= C.BLOCKS_NEED };
  const power = mk[2] === 'ok';
  const verdict = !power ? '관측(검정력 부족)' : Object.values(cond).every(Boolean) ? '통과' : '불합격';
  const U12 = units(C.H_ALT); const alt = stat(U12, u => u.sig);
  const grp = {}; for (const g of [...Object.keys(C.GROUP), 'other']) { const s = stat(U.filter(u => u.grp === g), u => u.sig); if (s.n) grp[g] = s; }
  const res = { at: new Date().toISOString(), verdict, cond, main: { ...all, p, fwd, bwd }, blocks, alt12: alt, grp };
  save('judged.json', res);
  console.log(JSON.stringify(res, null, 1));
  // 보조: 국내 증가까지 걸린 달 수, 신호 뒤 국내 증가가 없던 예
  const N = load('naver.json', {}); const lags = [];
  for (const u of U) for (const s of u.sig) if (s.f) { const k = N[u.t]; const i = NM.indexOf(s.m); let b = 0; for (let j = i - C.BASE_LEN; j < i; j++) b += k[NM[j]] || 0; const thr = Math.max(C.RISE * b / C.BASE_LEN, C.K_FLOOR); for (let j = i + 1; j <= i + C.H_MAIN; j++) if ((k[NM[j]] || 0) >= thr) { lags.push(j - i); break; } }
  const h = {}; for (const l of lags) h[l] = (h[l] || 0) + 1; console.log('국내 증가까지 달 수', JSON.stringify(h));
}

(async () => {
  if (arg('pool')) await pool();
  else if (arg('jobs')) jobs();
  else if (arg('merge')) merge(arg('merge'));
  else if (arg('events')) await events();
  else if (arg('naver')) await naver();
  else if (arg('base')) base();
  else if (arg('judge')) judge();
  else console.log('사용법은 파일 머리말');
})().catch(e => { console.error(e.message); process.exit(1); });
