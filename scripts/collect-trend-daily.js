/**
 * collect-trend-daily.js — 구글 트렌드 일별 인기 검색어(미국·한국) → Supabase trend_daily (2026-12-04)
 *
 *   node scripts/collect-trend-daily.js          # 받아서 저장
 *   node scripts/collect-trend-daily.js --dry    # 받기만 하고 출력
 *
 * 왜: 그날 받지 않으면 사라지는 출처라 매일 쌓는다(테마 레이더 — 새로 뜨는 단어 발견). 화면·매매 신호 없음.
 * RSS 한 번에 10건 안팎만 나온다 → 워크플로가 하루 4번 돈다. 같은 (나라, 검색어, 게시 시각)은 한 번만 저장.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const DRY = process.argv.includes('--dry');
const GEOS = ['US', 'KR'];
const UA = 'Mozilla/5.0 (compatible; investar-trend-collector/1.0)';

const dec = s => (s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const tag = (s, t) => { const m = new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(s); return m ? dec(m[1]) : null; };
function trafficMin(t) {
  const m = /^([\d.,]+)\s*([KM]?)\+?$/i.exec((t || '').replace(/\s/g, ''));
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, '')), u = m[2].toUpperCase();
  return Math.round(n * (u === 'K' ? 1e3 : u === 'M' ? 1e6 : 1));
}
function parse(xml, geo) {
  return xml.split('<item>').slice(1).map(it => {
    const news = it.split('<ht:news_item>').slice(1, 4).map(n => ({ title: tag(n, 'ht:news_item_title'), source: tag(n, 'ht:news_item_source'), url: tag(n, 'ht:news_item_url') }));
    const traffic = tag(it, 'ht:approx_traffic');
    const pub = new Date(tag(it, 'pubDate'));
    return { geo, query: tag(it, 'title'), pub_at: isNaN(pub) ? null : pub.toISOString(), traffic, traffic_min: trafficMin(traffic), news };
  }).filter(r => r.query && r.pub_at);
}

(async () => {
  const rows = [];
  for (const geo of GEOS) {
    const r = await fetch(`https://trends.google.com/trending/rss?geo=${geo}`, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`${geo} RSS HTTP ${r.status}`);
    const got = parse(await r.text(), geo);
    if (!got.length) throw new Error(`${geo} RSS 항목 0건 — 형식이 바뀌었을 수 있다`);
    rows.push(...got);
    console.log(`${geo}: ${got.length}건 — ${got.map(x => `${x.query}(${x.traffic})`).join(', ')}`);
  }
  if (DRY) return;
  const { createClient } = require('@supabase/supabase-js');
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
  const { error } = await sb.from('trend_daily').upsert(rows, { onConflict: 'geo,query,pub_at', ignoreDuplicates: true });
  if (error) throw new Error('저장 실패: ' + error.message);
  console.log(`저장 시도 ${rows.length}건 (이미 있던 것은 건너뜀)`);
})().catch(e => { console.error(e.message); process.exit(1); });
