/**
 * retry.js — 배치 스크립트의 DB 조회·텔레그램 발송 재시도 (2026-12-26)
 *
 * 왜: bonus-signals 가 2026-12-14 텔레그램 연결 실패(ETIMEDOUT), 2026-12-24 market_flow_daily
 *   조회 시간 초과(statement timeout) 한 번으로 단계 전체가 실패했다. 둘 다 다음 실행에서는 정상이었다.
 *
 * 일시적 오류만 다시 시도한다. 테이블 없음·권한·잘못된 요청은 기다려도 같으므로 바로 돌려준다.
 */
const DELAYS = [2000, 5000, 15000];
const sleep = ms => new Promise(r => setTimeout(r, ms));

const isTransientDb = (error, status) =>
  status === 429 || status >= 500 || error.code === '57014'
  || /statement timeout|fetch failed|ETIMEDOUT|ECONNRESET|socket hang up/i.test(error.message || '');

/**
 * Supabase **조회** 재시도. 쿼리 객체는 한 번 쓰고 버려야 하므로 만드는 함수를 받는다.
 * 반환은 supabase-js 응답 그대로({ data, error, ... }) — 오류 처리는 호출부가 한다.
 */
async function queryWithRetry(makeQuery, label, delays = DELAYS) {
  for (let i = 0; ; i++) {
    const res = await makeQuery();
    if (!res.error || i >= delays.length || !isTransientDb(res.error, res.status)) return res;
    console.log(`⏳ ${label} 조회 실패, ${delays[i] / 1000}초 뒤 재시도 ${i + 1}/${delays.length}: ${res.error.message}`);
    await sleep(delays[i]);
  }
}

/** 텔레그램 POST 재시도: 연결 실패·429·5xx 만. 그 밖의 응답은 그대로 반환, 끝까지 연결 실패면 throw. */
async function fetchWithRetry(url, options, label, delays = DELAYS) {
  for (let i = 0; ; i++) {
    let res, err;
    try { res = await fetch(url, options); } catch (e) { err = e; }
    const transient = err || res.status === 429 || res.status >= 500;
    if (!transient || i >= delays.length) { if (err) throw err; return res; }
    // URL 에 봇 토큰이 들어 있으므로 로그에는 label 만 쓴다
    const why = err ? (err.cause?.code || err.message) : `HTTP ${res.status}`;
    console.log(`⏳ ${label} 실패, ${delays[i] / 1000}초 뒤 재시도 ${i + 1}/${delays.length}: ${why}`);
    await sleep(delays[i]);
  }
}

module.exports = { queryWithRetry, fetchWithRetry };
