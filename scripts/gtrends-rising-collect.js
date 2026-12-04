/**
 * gtrends-rising-collect.js — 구글 트렌드 '급상승 검색어' 과거 수집 (테마 레이더 검출률 연구, research/gtrends 전용)
 *
 *   node scripts/gtrends-rising-collect.js --shard=0 --shards=8 --out=out
 *
 * 전체 범주는 월별, 세부 범주 7개는 분기별 (2022-12 ~ 2025-12, 미국·한국).
 * 구글 트렌드는 같은 IP에서 요청이 이어지면 429로 오래 막는다(2026-12-04 로컬 IP 실측).
 * 그래서 작업을 여러 러너(서로 다른 IP)로 나눠 돌린다. 결과는 artifact 로만 남긴다.
 */
const fs = require('fs');
const path = require('path');
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.split('=')[1] : d; };
const SHARD = +arg('shard', 0), SHARDS = +arg('shards', 1), OUT = arg('out', 'out');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
let cookie = '', pace = 12000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Cookie: cookie } }).catch(() => null);
    if (!r) { await sleep(15000); continue; }
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (sc.length) cookie = [cookie, ...sc.map(c => c.split(';')[0])].filter(Boolean).join('; ');
    if (r.status === 429) { pace = Math.min(pace * 1.5, 60000); await sleep(30000 * (i + 1)); continue; }
    return { status: r.status, text: await r.text() };
  }
  return { status: 429, text: '' };
}
const strip = t => JSON.parse(t.slice(t.indexOf('{')));
const CATS = [16, 8, 71, 44, 3, 5, 18];   // 뉴스 게임 음식 뷰티 엔터 IT 쇼핑
const last = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const jobs = [];
for (const geo of ['US', 'KR']) {
  for (let y = 2022; y <= 2025; y++) for (let m = 1; m <= 12; m++) {
    if (y === 2022 && m < 12) continue;
    const mm = String(m).padStart(2, '0');
    jobs.push({ geo, cat: 0, time: `${y}-${mm}-01 ${y}-${mm}-${last(y, m)}`, key: `${geo}|0|${y}-${mm}` });
  }
  for (let y = 2023; y <= 2025; y++) for (let q = 0; q < 4; q++) for (const cat of CATS) {
    const a = String(q * 3 + 1).padStart(2, '0'), b = String(q * 3 + 3).padStart(2, '0');
    jobs.push({ geo, cat, time: `${y}-${a}-01 ${y}-${b}-${last(y, q * 3 + 3)}`, key: `${geo}|${cat}|${y}Q${q + 1}` });
  }
}
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const F = path.join(OUT, `rising-${SHARD}.json`);
  const out = {};
  const mine = jobs.filter((_, i) => i % SHARDS === SHARD);
  await get('https://trends.google.com/trends/explore?geo=US');
  let n = 0, fail = 0;
  for (const j of mine) {
    n++;
    const req = { comparisonItem: [{ keyword: '', geo: j.geo, time: j.time }], category: j.cat, property: '' };
    const ex = await get(`https://trends.google.com/trends/api/explore?hl=en-US&tz=-540&req=${encodeURIComponent(JSON.stringify(req))}`);
    let w = null;
    try { w = ex.status === 200 ? strip(ex.text).widgets.find(x => x.id === 'RELATED_QUERIES') : null; } catch { }
    if (!w) { fail++; console.log(`[${n}/${mine.length}] ${j.key} explore ${ex.status}`); await sleep(pace); continue; }
    await sleep(2500);
    const d = await get(`https://trends.google.com/trends/api/widgetdata/relatedsearches?hl=en-US&tz=-540&req=${encodeURIComponent(JSON.stringify(w.request))}&token=${w.token}`);
    if (d.status !== 200) { fail++; console.log(`[${n}/${mine.length}] ${j.key} related ${d.status}`); await sleep(pace); continue; }
    const L = strip(d.text).default.rankedList;
    out[j.key] = { top: ((L[0] || {}).rankedKeyword || []).map(k => k.query), rising: ((L[1] || {}).rankedKeyword || []).map(k => [k.query, k.formattedValue]) };
    fs.writeFileSync(F, JSON.stringify(out));
    console.log(`[${n}/${mine.length}] ${j.key} 급상승 ${out[j.key].rising.length} (간격 ${Math.round(pace / 1000)}초)`);
    await sleep(pace);
  }
  console.log(`끝: 성공 ${Object.keys(out).length}, 실패 ${fail} / ${mine.length}`);
})();
