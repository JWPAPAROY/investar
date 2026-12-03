/**
 * Polymarket 거시 사건 확률 이력 수집 (2026-12-03, 테마 레이더 연구용)
 *
 *   node scripts/polymarket-collect.js --out=out/polymarket      # 목록 + 가격 이력
 *   node scripts/polymarket-collect.js --out=out/pm --list-only   # 목록만(한국에서도 됨)
 *
 * 왜 GitHub Actions 에서 돌리나: Polymarket 이 Cloudflare 에서 한국 IP 를 막는다(clob·data-api 가 451).
 *   목록 API(gamma)는 열려 있다. 가격 이력(clob /prices-history)은 미국 러너에서 받는다.
 *   읽기 전용 공개 데이터이며 거래·계정은 없다.
 *
 * 범위: TAGS 의 이벤트 중 거래액 MIN_VOL 이상. 코인·주식 하루짜리 등락 시장은 잡음이라 태그에서 뺐다.
 * 출력: events.json(이벤트·시장 메타), history.jsonl(시장별 YES 토큰 일별 가격 [[unix초, 가격], ...])
 */
const fs = require('fs');
const path = require('path');

const arg = k => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const OUT = arg('out') || 'out/polymarket';
const LIST_ONLY = process.argv.includes('--list-only');
const PROBE = process.argv.includes('--probe');   // 가격 이력 요청 방식 진단(닫힌 시장 몇 개에 여러 방식을 대 본다)
const MIN_VOL = +(arg('min-vol') || 100000);
const TAGS = ['economy', 'fed-rates', 'fed', 'tariffs', 'trade-war', 'recession', 'inflation', 'geopolitics', 'china', 'south-korea', 'north-korea', 'ai', 'oil'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url) {
  for (let i = 0; i < 5; i++) {
    let wait = 2000 * (i + 1);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.status === 429) wait = Math.max(wait, (+r.headers.get('retry-after') || 10) * 1000);
      if (r.status === 451) throw Object.assign(new Error('451 지역 차단 — 미국 러너에서 실행할 것'), { fatal: true });
      if (r.status === 422) throw Object.assign(new Error('HTTP 422'), { status: 422 });
      if (!r.ok) { const body = (await r.text()).slice(0, 160).replace(/\s+/g, ' '); throw Object.assign(new Error(`HTTP ${r.status} ${body}`), { status: r.status }); }
      return await r.json();
    } catch (e) { if (e.fatal || e.status === 422 || e.status === 400 || i === 4) throw e; await sleep(wait); }
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  // ① 이벤트 목록 (태그별, 열림·닫힘 모두, 100개씩)
  const events = new Map();
  for (const tag of TAGS) {
    for (const closed of ['true', 'false']) {
      for (let off = 0; off <= 20000; off += 100) {
        let ev;
        try { ev = await getJson(`https://gamma-api.polymarket.com/events?tag_slug=${tag}&closed=${closed}&limit=100&offset=${off}`); }
        catch (e) { if (e.status !== 422) throw e; console.log(`  ${tag} closed=${closed}: offset ${off} 에서 422 — 이 주제는 여기까지`); break; }
        if (!Array.isArray(ev) || !ev.length) break;
        for (const e of ev) {
          if ((+e.volume || 0) < MIN_VOL) continue;
          const cur = events.get(e.id) || { id: e.id, slug: e.slug, title: e.title, start: e.startDate, end: e.endDate, closed: e.closed, volume: +e.volume || 0, tags: [], markets: [] };
          if (!cur.tags.includes(tag)) cur.tags.push(tag);
          if (!cur.markets.length) {
            cur.markets = (e.markets || []).map(m => {
              let toks = []; let outs = [];
              try { toks = JSON.parse(m.clobTokenIds || '[]'); outs = JSON.parse(m.outcomes || '[]'); } catch {}
              return { id: m.id, q: m.question, cond: m.conditionId, yes: toks[0] || null, outcomes: outs, start: m.startDate, end: m.endDate || m.closedTime, volume: +m.volume || 0, closed: m.closed, final: m.outcomePrices };
            }).filter(m => m.yes);
          }
          events.set(e.id, cur);
        }
        if (ev.length < 100) break;
        await sleep(150);
      }
    }
    console.log(`  ${tag}: 누적 이벤트 ${events.size}`);
  }
  const evs = [...events.values()].sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  fs.writeFileSync(path.join(OUT, 'events.json'), JSON.stringify(evs));
  const all = evs.flatMap(e => e.markets.map(m => ({ ...m, event: e.id })));
  // 발언 맞히기('Will Powell say …')·언급 횟수 시장은 거시 확률이 아니라 잡음이라 뺀다
  const markets = all.filter(m => m.volume >= MIN_VOL && !/\bsays?\b|mention|times during/i.test(m.q));
  console.log(`이벤트 ${evs.length}, 시장 ${all.length} → 시장 거래액 $${MIN_VOL.toLocaleString()} 이상·발언류 제외 ${markets.length}`);
  if (LIST_ONLY) return;

  if (PROBE) {
    const closed = markets.filter(m => m.closed && m.end).slice(-4);
    const open = markets.filter(m => !m.closed).slice(0, 2);
    for (const m of [...closed, ...open]) {
      const s = Math.floor(Date.parse(m.start) / 1000), e = Math.floor(Date.parse(m.end) / 1000) || Math.floor(Date.now() / 1000);
      console.log(`\n■ ${m.q} | closed=${m.closed} | ${m.start} ~ ${m.end} | 거래액 $${Math.round(m.volume).toLocaleString()}`);
      const tries = [
        `interval=max&fidelity=1440`,
        `interval=max&fidelity=60`,
        `interval=all&fidelity=1440`,
        `startTs=${s}&endTs=${Math.min(s + 90 * 86400, e)}&fidelity=1440`,
        `startTs=${s}&endTs=${Math.min(s + 14 * 86400, e)}&fidelity=60`,
        `startTs=${s}&endTs=${Math.min(s + 7 * 86400, e)}&fidelity=60`,
        `startTs=${s}&fidelity=1440`,
        `startTs=${e - 30 * 86400}&endTs=${e}&fidelity=720`,
      ];
      for (const q of tries) {
        try { const j = await getJson(`https://clob.polymarket.com/prices-history?market=${m.yes}&${q}`); const h = (j && j.history) || []; console.log(`  OK  ${q} -> ${h.length}점${h.length ? ' ' + new Date(h[0].t * 1000).toISOString().slice(0, 10) + '~' + new Date(h.at(-1).t * 1000).toISOString().slice(0, 10) : ''}`); }
        catch (err) { console.log(`  ERR ${q} -> ${err.message}`); }
        await sleep(300);
      }
    }
    return;
  }

  // ② 시장별 YES 토큰 일별 가격. 닫힌 시장은 interval=max 가 비는 경우가 있어 시작·끝 시각을 직접 준다.
  const out = fs.createWriteStream(path.join(OUT, 'history.jsonl'));
  let ok = 0, empty = 0, fail = 0;
  for (const [i, m] of markets.entries()) {
    const s = Math.floor(Date.parse(m.start || '2020-01-01') / 1000) || 1577836800;
    const e = Math.min(Math.floor(Date.parse(m.end || '') / 1000) || Infinity, Math.floor(Date.now() / 1000));
    let h = [];
    try {
      // 한 번에 너무 긴 구간은 거절될 수 있어 90일씩 나눠 받는다
      for (let a = s; a < e; a += 90 * 86400) {
        const j = await getJson(`https://clob.polymarket.com/prices-history?market=${m.yes}&startTs=${a}&endTs=${Math.min(a + 90 * 86400, e)}&fidelity=1440`);
        for (const p of (j && j.history) || []) h.push([p.t, p.p]);
        await sleep(120);
      }
    } catch (err) {
      if (err.fatal) throw err;
      fail++; console.log(`  실패 ${m.q}: ${err.message}`); continue;
    }
    const seen = new Set(); h = h.filter(([t]) => !seen.has(t) && seen.add(t)).sort((x, y) => x[0] - y[0]);
    if (h.length) ok++; else empty++;
    out.write(JSON.stringify({ id: m.id, event: m.event, q: m.q, h }) + '\n');
    if ((i + 1) % 200 === 0) console.log(`  가격 ${i + 1}/${markets.length} (있음 ${ok}, 빈 것 ${empty}, 실패 ${fail})`);
  }
  out.end();
  console.log(`가격 이력: 있음 ${ok}, 빈 것 ${empty}, 실패 ${fail}`);
})().catch(e => { console.error(e); process.exit(1); });
