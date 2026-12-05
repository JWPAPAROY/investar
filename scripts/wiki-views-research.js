/**
 * wiki-views-research.js — 위키 월간 조회수 일괄 수집 (테마 레이더 '꾸준한 성장' 탐지 검출률 연구, research 브랜치 전용)
 *   node scripts/wiki-views-research.js --shard=0 --shards=20 --out=out
 * 위키미디어 조회수 API 는 IP 하나에 초당 0.5회 안팎만 허용(2026-12-05 실측) → 러너 여러 개로 나눈다.
 * 작업 목록 research/wiki-jobs.json: {k, lang, t, red} — red=1 이면 넘겨주기(옛 제목, 최대 30개) 조회수도 합산.
 * 끝내 실패한 작업은 {error} 로 남긴다(부분 자료를 정상처럼 남기지 않는다).
 */
const fs = require('fs'), path = require('path');
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.split('=')[1] : d; };
const SHARD = +arg('shard', 0), SHARDS = +arg('shards', 1), OUT = arg('out', 'out');
const UA = { 'User-Agent': 'investar-theme-radar/0.1 (personal research script; github actions)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let next = 0, pace = 1100;
async function get(u) {
  for (let i = 0; i < 8; i++) {
    const now = Date.now(); if (next > now) await sleep(next - now); next = Date.now() + pace;
    const r = await fetch(u, { headers: UA }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && r.status === 404) return null;
    if (r && r.status === 429) { pace = Math.min(pace * 1.3, 5000); const ra = +(r.headers.get('retry-after') || 30); await sleep((ra + 1) * 1000); continue; }
    await sleep(5000 * (i + 1));
  }
  throw new Error('fail');
}
async function monthly(lang, t) {
  const j = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${encodeURIComponent(t.replace(/ /g, '_'))}/monthly/2015070100/2025123100`);
  const o = {}; for (const it of j?.items || []) o[it.timestamp.slice(0, 6)] = it.views; return o;
}
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = JSON.parse(fs.readFileSync('research/wiki-jobs.json', 'utf8')).filter((_, i) => i % SHARDS === SHARD);
  const out = {}; let n = 0, fail = 0;
  for (const j of jobs) {
    n++;
    try {
      let ts = [j.t];
      if (j.red) {
        const q = await get(`https://${j.lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(j.t)}&prop=redirects&rdlimit=30&rdnamespace=0`);
        const p = Object.values(q?.query?.pages || {})[0] || {}; ts = [p.title || j.t, ...(p.redirects || []).map(r => r.title)];
      }
      const sum = {}; for (const t of ts) for (const [m, v] of Object.entries(await monthly(j.lang, t))) sum[m] = (sum[m] || 0) + v;
      out[j.k] = { title: ts[0], n: ts.length, v: sum };
    } catch { fail++; out[j.k] = { error: true }; }
    if (n % 50 === 0) { fs.writeFileSync(path.join(OUT, `views-${SHARD}.json`), JSON.stringify(out)); console.log(`${n}/${jobs.length} 실패 ${fail} 간격 ${pace}ms`); }
  }
  fs.writeFileSync(path.join(OUT, `views-${SHARD}.json`), JSON.stringify(out));
  console.log(`끝 ${n} 실패 ${fail}`);
})();
