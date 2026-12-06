/**
 * 테마 레이더 — 해외 성장 → 국내 (2026-12-05)
 *
 * 영어 위키 월간 조회수가 '꾸준히 커지기 시작한 달'(해외 성장 신호)을 찾고, 그 대상의 국내 네이버 검색량이 그 뒤 늘었는지 본다.
 * 규칙은 LAG_VERDICT.md(research/gtrends 브랜치)와 같다. 그 판정은 불합격이었다(2026-12-05):
 *   신호 뒤 6개월 국내 증가 19.7% vs 평상시 1.8% 이지만, 신호 앞 6개월에도 14.7% 늘어 '국내가 따라온다'는 기준(+5%p)에 0.04%p 미달.
 *   사용자 결정으로 칸을 만들되, 화면에 과거 신호의 국내 증가율·국내 선행률을 매달 다시 계산해 같이 보여 준다(고정 문구 없음).
 * 수집: scripts/collect-theme-radar.js, 워크플로 theme-radar.yml(매달), 저장 macro_snapshot 'theme_radar'.
 */
const RULE = { MIN: 15000, FAST: 3, FAST_EACH: 2, SLOW: 2.5, FLOOR: 1000, EPISODE_GAP: 6 };
const KR_RULE = { REF: '유튜브', K_FLOOR: 0.01, RISE: 3, BASE_LEN: 6, H: 6, QUIET: 6 };
const SIG_FROM = '201701';
const KR_QID = 'Q884', MAX_KW = 8, SHORT_EN = 7;

const CLASSES = {
  website: 'Q35127', mobile_app: 'Q620615', online_service: 'Q19967801', chatbot: 'Q870780', llm: 'Q115305900', software: 'Q7397',
  web_app: 'Q189210', sns: 'Q3220391', video_game: 'Q7889', internet_meme: 'Q2927074', business: 'Q4830453', company: 'Q783794',
  dish: 'Q746549', food: 'Q2095', drink: 'Q40050',
  viral_video: 'Q1030329', internet_phenomenon: 'Q6056014', slang: 'Q8102', neologism: 'Q130989', dessert: 'Q182940', snack: 'Q749316', subculture: 'Q264965',
  // 2026-12-06 추가 — 국내 테마로 이어지기 쉬운 분야(제품·기기·의약·암호화폐). 스마트폰 모델(1,400개)은 출시마다 뛰는 게 당연해 뺐다
  product_model: 'Q10929058', vr_headset: 'Q122978453', robot_type: 'Q126414694', trade_name: 'Q1417728', drug: 'Q12140',
  crypto: 'Q13479982', meme_coin: 'Q109536316', nft: 'Q55648452', t2v_model: 'Q115517227', public_company: 'Q891723',
};
const BY_YEAR = ['video_game', 'business', 'company', 'software'];
const GROUP = {
  game: ['video_game'],
  tech: ['website', 'mobile_app', 'online_service', 'chatbot', 'llm', 'software', 'web_app', 'sns', 't2v_model'],
  product: ['product_model', 'vr_headset', 'robot_type', 'trade_name', 'drug'],
  crypto: ['crypto', 'meme_coin', 'nft'],
  company: ['business', 'company', 'public_company'],
  culture: ['internet_meme', 'dish', 'food', 'drink', 'viral_video', 'internet_phenomenon', 'slang', 'neologism', 'dessert', 'snack', 'subculture'],
};
const groupOf = cls => Object.entries(GROUP).find(([, cl]) => cls.some(x => cl.includes(x)))?.[0] || 'other';

// 2015-07 ~ last(YYYYMM) 월 목록
function monthsTo(last) {
  const out = [];
  for (let y = 2015; ; y++) for (let m = 1; m <= 12; m++) {
    if (y === 2015 && m < 7) continue;
    const k = `${y}${String(m).padStart(2, '0')}`; if (k > last) return out; out.push(k);
  }
}
const addMonths = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(4) - 1 + n; return `${Math.floor(t / 12)}${String(t % 12 + 1).padStart(2, '0')}`; };
const monthDiff = (a, b) => (+b.slice(0, 4) * 12 + +b.slice(4)) - (+a.slice(0, 4) * 12 + +a.slice(4));

// 해외 성장: 켜진 달 전체와 국면 시작 달
function episodes(v, MONTHS) {
  const a = MONTHS.map(m => v[m] || 0);
  const mean = (i, j) => { let s = 0; for (let k = i; k <= j; k++) s += a[k]; return s / (j - i + 1); };
  const L = i => mean(i - 2, i);
  const on = [], info = {};
  for (let i = 14; i < a.length; i++) {
    const l = L(i); if (l < RULE.MIN) continue;
    const b6 = Math.max(RULE.FLOOR, mean(i - 8, i - 6)), b12 = Math.max(RULE.FLOOR, mean(i - 14, i - 12));
    const fast = l >= RULE.FAST * b6 && Math.min(a[i], a[i - 1], a[i - 2]) >= RULE.FAST_EACH * b6;
    const slow = l >= RULE.SLOW * b12 && l >= L(i - 3) && L(i - 3) >= L(i - 6);
    if (fast || slow) { on.push(i); info[MONTHS[i]] = { L: Math.round(l), mult: Math.round((fast ? l / b6 : l / b12) * 10) / 10, arm: fast ? 'fast' : 'slow' }; }
  }
  const starts = on.filter((i, j) => j === 0 || i - on[j - 1] >= RULE.EPISODE_GAP).map(i => MONTHS[i]);
  return { on: on.map(i => MONTHS[i]), starts, info };
}

// 국내 검색어: 한국어 위키 제목, 위키데이터 한국어 이름·별칭, 영어 제목(괄호 구분자 + 한 단어 7글자 이하면 일반어 위험이라 제외)
const strip = s => s.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
function keywords(title, wd) {
  const kw = [];
  if (wd.kowiki) kw.push(strip(wd.kowiki));
  if (wd.label) kw.push(strip(wd.label));
  for (const a of wd.aliases || []) kw.push(strip(a));
  const en = strip(title);
  if (!(/\(/.test(title) && !/\s/.test(en) && en.length <= SHORT_EN)) kw.push(en);
  return [...new Set(kw.filter(k => k.length >= 2 && !/^\d+$/.test(k)))].slice(0, MAX_KW);
}

// 국내 증가: t 다음 1~H달 중 k ≥ max(3 × 직전 6개월 평균, 0.01). backward=true 면 t 앞 H달(국내 선행).
//   반환: null(자료 부족) | 0 | 증가한 첫 달까지 달 수(1..H, backward 면 음수)
function rise(k, NM, t, H, backward) {
  const i = NM.indexOf(t); if (i < 0) return null;
  const val = j => k[NM[j]] || 0;
  const s = backward ? i - H : i + 1, e = backward ? i - 1 : i + H;   // 보는 구간
  const bs = (backward ? s : i) - KR_RULE.BASE_LEN;                     // 기준: 그 구간 바로 앞 6개월(앞으로 = t−6..t−1)
  if (bs < 0 || e >= NM.length) return null;
  let b = 0; for (let j = bs; j < bs + KR_RULE.BASE_LEN; j++) b += val(j);
  const thr = Math.max(KR_RULE.RISE * b / KR_RULE.BASE_LEN, KR_RULE.K_FLOOR);
  for (let j = s; j <= e; j++) if (val(j) >= thr) return j - i;
  return 0;
}
// 진행 중(아직 H달이 안 지난) 신호의 국내 상태: 지금까지 증가했으면 그 달 수, 아니면 0
function riseSoFar(k, NM, t) {
  const i = NM.indexOf(t); if (i < KR_RULE.BASE_LEN) return null;
  let b = 0; for (let j = i - KR_RULE.BASE_LEN; j < i; j++) b += k[NM[j]] || 0;
  const thr = Math.max(KR_RULE.RISE * b / KR_RULE.BASE_LEN, KR_RULE.K_FLOOR);
  for (let j = i + 1; j < NM.length && j <= i + KR_RULE.H; j++) if ((k[NM[j]] || 0) >= thr) return j - i;
  return 0;
}

module.exports = { RULE, KR_RULE, SIG_FROM, KR_QID, CLASSES, BY_YEAR, GROUP, groupOf, monthsTo, addMonths, monthDiff, episodes, keywords, rise, riseSoFar };
