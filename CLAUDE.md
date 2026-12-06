# Investar - AI 기반 주식 스크리닝 시스템

> **현재 운영 파라미터** (자동 갱신): [OPERATING_STATE.md](./OPERATING_STATE.md)
> **주간 진단 이력** (auto-append): [WEEKLY_DIAGNOSTICS.md](./WEEKLY_DIAGNOSTICS.md)

## 프로젝트 개요

**Investar**는 한국투자증권 OpenAPI를 활용한 거래량 기반 주식 종목 발굴 시스템입니다.

- **목적**: 거래량 지표로 급등 "예정" 종목 선행 발굴 (Volume-Price Divergence)
- **기술 스택**: Node.js, React (CDN), Vercel Serverless, KIS OpenAPI, Supabase
- **배포 URL**: https://investar-xi.vercel.app
- **버전**: 3.98
- **최종 업데이트**: 2026-09-07

**핵심 철학**: "거래량 폭발 + 가격 미반영 = 급등 예정 신호"

---

## 📁 프로젝트 구조

```
investar/
├── api/                          # Vercel Serverless Functions
│   ├── screening/
│   │   ├── recommend.js         # 종합집계 API (TOP3는 텔레그램/DB와 동일 경로, v3.94)
│   │   ├── analyze.js           # 종목 분석 (최대 15개)
│   │   └── prediction.js        # 해외 지수 기반 전망
│   ├── patterns/
│   │   ├── index.js             # 성공 패턴 분석 + 수집
│   ├── recommendations/
│   │   ├── performance.js       # 성과 추적 API
│   │   ├── save.js              # 추천 저장 API
│   │   └── update-prices.js     # 일별 가격 업데이트
│   ├── cron/
│   │   └── save-daily-recommendations.js  # 결산/알림/추적 + 텔레그램 웹훅
│   ├── portfolio/index.js       # 저PBR 포트폴리오 + ?view=bonus 무상증자 신호
│   └── _bonusView.js            # ↑ 무상증자 본체. **언더스코어 접두 = Vercel이 함수로 안 잡음**
│
├── api/koreainvestment/          # 한국투자증권 OpenAPI 공식 문서 (카테고리별)
│
├── backend/                      # 백엔드 로직
│   ├── marketCalendar.js        # KRX 거래일/휴장일 단일 출처 (휴장일 추가는 여기서만)
│   ├── top3Ranking.js           # TOP3 순위(🥇🥈🥉) 단일 출처 (v387 정렬은 여기서만)
│   ├── kisApi.js                # KIS OpenAPI 클라이언트
│   ├── screening.js             # 스크리닝 엔진 (점수 계산 핵심)
│   ├── marketRegime.js          # momentum/broad 레짐 판정 (시총 플로어 스위치)
│   ├── similarityMatcher.js     # 종목별 유사 매칭 (기대수익)
│   ├── volumeIndicators.js      # 거래량 지표 (OBV, VWAP, MFI)
│   ├── advancedIndicators.js    # 고급 지표 (고래, 탈출속도, 비대칭)
│   ├── overnightPredictor.js     # 해외 지수 기반 시장 방향 예측
│   ├── momentumAnalyzer.js      # 장중 모멘텀 분석 (6차원 복합 시그널)
│   ├── supabaseClient.js        # Supabase 클라이언트
│   ├── supabasePaging.js        # **페이지네이션 정렬키 단일 출처** (미등록 테이블은 throw)
│   ├── portfolio.js             # 저PBR·저변동 포트폴리오 구성 규칙
│   └── disclosureTypes.js       # 공시 유형 분류 단일 출처 (사전등록 11종)
│
├── index.html                    # React SPA 프론트엔드
├── tracking-dashboard.html       # 성과 추적 대시보드
├── server.js                     # 로컬 개발 서버
├── vercel.json                   # Vercel 설정 + Cron 스케줄
├── CLAUDE.md                     # 이 문서
├── SUPABASE_SETUP.md             # Supabase 설정 가이드
├── supabase-*.sql                # DB 스키마 (참고용)
└── .env.example                  # 환경변수 템플릿
```

---

## 🎯 종목 포착 로직 (Screening Pipeline)

### Phase 1: 종목 풀 확보

KIS OpenAPI에서 5가지 순위를 1회씩 조회하여 종목 풀을 구성한다.
(API는 시장 구분 파라미터와 무관하게 KOSPI+KOSDAQ 통합 30개를 반환, 시장 태깅은 종목코드 기반)

```
거래량 증가율 순위  30개  (핵심 VPD 신호, FID_BLNG_CLS_CODE=1)
거래량 순위        30개  (절대 거래량, FID_BLNG_CLS_CODE=0)
거래대금 순위      30개  (메가캡 보완, FID_BLNG_CLS_CODE=3)
거래회전율 순위    30개  (유통량 대비 거래 활발, FID_BLNG_CLS_CODE=2)
등락률 상승 순위   30개  (풀 다양성 확보, TR_ID=FHPST01700000)
────────────────────────────────────
합계: 150개 → ETF/ETN 필터링 → 중복 제거 → 최종 ~100개 (v3.98 이후)
```

> **⚠️ v3.98 (2026-11-11): ETF/ETN은 API 요청 단계에서 뺀다** (`kisApi.js` `VOLUME_RANK_EXCLUDE = '0000001100'`,
> `FID_TRGT_EXLS_CLS_CODE`의 7번째 자리 = ETF, 8번째 자리 = ETN, 한 자리씩 실측으로 확인).
> 그전에는 '제외 없음'으로 30개를 받은 뒤 이름 키워드로 버리고 있어서, 30개 중 실제 종목이
> 거래량 증가율 1개, 거래량 5개, 회전율 15개, 거래대금 11개뿐이었다(풀 53개). 발견 계기는 한미약품
> (시총 6.6조, 11거래일 +47%)이 풀에 한 번도 못 들어온 일이다. 수정 후 풀은 104개(키워드 필터 수정 후 108개), 스크리닝 시간은
> 14.9초→17.4초(로컬). 등락률 API(`FHPST01700000`)는 원래 ETF가 거의 없어 적용하지 않았다.
> **이 변경 전후로 풀 구성이 달라지므로, 2026-11-11 전후 TOP3 성과를 한 표본으로 섞지 말 것.**

**참고**: KIS 거래량순위 API(`FHPST01710000`)는 1회 호출 시 최대 30개만 반환하며, 페이지네이션 미지원. 5개 API × 1회 = 5호출로 풀 구성.

ETF 필터 (`isNonStockItem`, v3.98 재작성): **이름 첫 단어가 ETF 브랜드**(KODEX·TIGER·RISE·ACE·PLUS·SOL 등 `ETF_BRANDS`)이거나 `ETF, ETN, ELW, 스팩, SPAC, 리츠, REIT, 인버스, 레버리지, 선물` 포함 시 제외. 짧은 키워드 부분 일치(KB·NH·TR·파워)는 실제 종목을 빼서 폐기. 검증: `node scripts/nonstock-filter-check.js`

### Phase 2: 종목별 데이터 수집

각 종목마다 3가지 KIS API 호출 (Rate Limit: 200ms 간격, 초당 18회):

| API | 반환 데이터 | 용도 |
|-----|-----------|------|
| `getCurrentPrice()` | 현재가, 거래량, 시가총액 | Base Score 시총 보정, 현재가 기준 |
| `getDailyChart(30)` | 최근 30일 OHLCV (내림차순, [0]=최신) | 모든 지표 계산의 기반 |
| `getInvestorData(10)` | 최근 10일 기관/외국인 순매수 | 수급등급 + 기관 진입 가속 점수 |

**⚠️ 정렬 방향이 API마다 다르다 — 이 비대칭이 v3.94에서 시스템 최대 결함의 원인이었다.**

| API | 정렬 | `[0]` | 최신 데이터 위치 |
|-----|------|-------|-----------------|
| `getDailyChart()` | **내림차순** | 오늘 | `[0]` |
| `getInvestorData()` | **오름차순** | 가장 오래된 날 | **마지막** |

- chartData: `slice(0, N)` = 최근 N개, `slice(N)` = "N일 전 시점". `slice(-N)` 사용 금지.
- investorData: **최신은 뒤에 있다.** 연속 순매수일은 `for (let i = len-1; i >= 0; i--)`로 세야 하고,
  "N일 전 시점"은 `slice(0, len - N)`이다. 앞에서부터 세면 **가장 오래된 날부터 세는 것**이 된다.
- v3.94 이전엔 `checkInstitutionalFlow`가 앞에서부터 세어 수급일수가 10종목 중 8종목에서 틀렸고
  (TOP3 정렬 1차 키), `calculateStateAtDay`의 `investorData.slice(daysAgo)`는 항상 빈 배열이 되어
  "D-5 대비 기관 진입 가속"이 축퇴돼 있었다. 순서 가정을 바꾸려면 `advancedIndicators.js`,
  (날짜 맵이라 무관)를 **함께** 확인할 것.

### Phase 3: 지표 분석

4개 모듈에서 지표를 계산하여 Phase 4 점수 계산에 전달한다.

#### 3-1. 기본 거래량 지표 (`volumeIndicators.js`)

| 지표 | 계산 방식 | 용도 |
|------|----------|------|
| **거래량 비율** | 당일 거래량 / 20일 평균 거래량 | Base Score (0-8점) |
| **OBV** | 가격 상승일 +volume, 하락일 -volume 누적 | 추세 확인 (표시용) |
| **VWAP** | Σ(TP × Volume) / Σ(Volume), TP=(H+L+C)/3 | 가격 위치 판단 (표시용) |
| **MFI(14)** | 14일 Money Flow Index (0-100) | 과매수/과매도 판단 |
| **VPD** | volumeRatio - priceRatio (아래 상세) | Base Score (0-7점) |

**Volume-Price Divergence (VPD) 계산**:
```
volumeRatio = 당일 거래량 / 20일 평균 거래량
priceChange = ((현재가 - 20일 평균가) / 20일 평균가) × 100
priceRatio  = |현재가 - 평균가| / 평균가 + 1.0
divergence  = volumeRatio - priceRatio

의미: divergence > 0 → 거래량은 급증했는데 가격은 아직 안 오름 → 급등 예정 신호
```

VPD divergenceScore (volumeIndicators.js에서 계산, 참고용):

| 조건 | 점수 | 등급 |
|------|------|------|
| divergence ≥ 3.0 && 가격 ±10% && VPT↑ | 28-35 | Quiet Accumulation |
| divergence ≥ 2.0 && 가격 ±15% && VPT↑ | 20-27 | Early Stage |
| divergence ≥ 1.0 && VPT↑ | 12-19 | Moderate |
| divergence ≥ 0.5 && VPT↑ | 5-11 | Weak Signal |
| 가격 > 20% 급등 또는 VPT↓ | -15~-25 | Already Surged (페널티) |

#### 3-2. 고급 지표 (`advancedIndicators.js`)

**활성 지표 3개** (나머지 6개는 v3.24에서 제거, 더미 반환):

**고래 감지 (`detectWhale`)**

대량 거래량 + 큰 가격 변동이 동시 발생하면 고래(대형 투자자)의 진입/이탈로 판단.

| 항목 | 조건 |
|------|------|
| 거래량 | 시총 < 1조: 2.0배 이상 / 1-10조: 1.5배 이상 / 10조+: 1.2배 이상 (vs 20일 평균) |
| 가격 변동 | ±3% 이상 (절대값) |
| 매수고래(🐋) | close > open (양봉) |
| 매도고래(🐳) | close < open (음봉) |
| 윗꼬리 페널티 | 매수고래 && 윗꼬리 ≥ 30% → 강도(intensity) 50% 감소 |

**탈출 속도 (`detectEscapeVelocity`)**

저항선 돌파 + 강한 마감 + 대량 거래를 동시에 만족하면 강력한 상승 신호.

| 조건 | 임계값 |
|------|--------|
| 저항선 돌파 | 종가 > 과거 25일(최근 5일 제외) 중 최고가 |
| 거래량 급증 | 당일 거래량 ≥ 20일 평균 × 2.0 |
| 양봉 | close > open |
| 강한 마감 | closingStrength ≥ 70% ((close-low)/(high-low)×100) |
| 고가 유지 | highDecline < 10% ((high-close)/high×100) |
| 윗꼬리 과다 | highDecline ≥ 10% → 감점 신호 (-10점 SignalAdj) |

5개 조건 모두 충족 시 `detected: true` → +5점 SignalAdj.

**비대칭 거래량 (`calculateAsymmetricVolume`)**

최근 20일간 상승일 총 거래량 vs 하락일 총 거래량 비율.

```
ratio = 상승일 총 거래량 / 하락일 총 거래량
```

| ratio | 신호 |
|-------|------|
| > 1.5 | 강한 매수세 (고래 확인 조건에 사용) |
| < 0.7 | 강한 매도세 |
| 0.7-1.5 | 없음 (중립) |


#### 3-3. 선행 지표 — **2026-09-07 삭제 완료**

`smartPatternMining.js`(945줄) · `volumeDnaExtractor.js`(631줄) · `api/patterns/volume-dna.js`(201줄) ·
프론트 `🧬 DNA 추출` 탭(461줄)을 모두 제거했다.

근거는 To-Do #6-B가 스스로 정한 조건이다:

> 재개 조건: #6-A 검증에서 알파가 확인되면 (…) **알파가 없으면 두 모듈은 삭제 후보.**

**#6-A(깔때기 뒤집기)는 2026-08-24 641거래일·독립블록 67.3으로 기각 확정**됐다(세 번 다시 찾아 세 번 기각).
따라서 재개 조건이 영구히 불성립 → 삭제 조건 충족.

덧붙여 두 모듈은 `chartData`가 오름차순이라 가정했으나 실제는 내림차순이라 **시간축이 뒤집혀** 있었다.
`volumeDnaExtractor`의 `accelerating`(거래량 가속) 판정은 실제로는 **감속**을 의미했고,
`smartPatternMining`은 하락을 급등으로 라벨링했다(삼성전자 −10.8%를 +12.16%로).
다만 둘 다 **점수·TOP3에 반영되지 않았고**, DNA 탭은 사용자 확인 결과 **한 번도 실행된 적이 없다**
— 잘못된 신호가 실제 판단에 쓰인 적은 없다.

부수 효과: 서버리스 함수 10 → 9, 탭 8 → 7(가로 스크롤 해소). 되살릴 일이 생기면 git history 참고.

### Phase 4: 점수 계산 (`screening.js`)

```
총점(0-100) = Base(0-25) + Whale(0/15/30) + Momentum(0-30) + Trend(0-15) + SignalAdj
             → Math.min(100) cap, Math.max(0) floor
```

---

## 📊 점수 체계 상세 (Scoring System)

### 1. Base Score (0-25점) — `calculateTotalScore()`

종목의 기본 품질을 평가하는 점수. 5개 서브 컴포넌트의 합산.

#### 1-1. 거래량 비율 (0-8점)

| volumeRatio (당일/20일평균) | 점수 |
|---------------------------|------|
| 1.0 ≤ ratio < 2.0 | 8점 (황금구간: 적당히 증가) |
| 2.0 ≤ ratio < 3.0 | 5점 |
| 3.0 ≤ ratio < 5.0 | 2점 |
| ratio ≥ 5.0 또는 < 1.0 | 0점 (과도하거나 감소) |

#### 1-2. VPD raw (0-7점)

VPD(Volume-Price Divergence) = volumeRatio - priceRatio. 거래량은 폭발했는데 가격이 아직 안 오른 종목일수록 고득점.

| divergence | 점수 |
|-----------|------|
| ≥ 3.0 | 7점 |
| ≥ 2.0 | 5점 |
| ≥ 1.0 | 4점 |
| ≥ 0.5 | 2점 |
| > 0 | 1점 |
| ≤ 0 | 0점 |

#### 1-3. 시가총액 보정 (-5 ~ +7점)

대형주일수록 가산, 소형주에 페널티. 시총 단위: 억 원.

| 시총 | 점수 |
|------|------|
| ≥ 1조 (10,000억) | +7점 |
| ≥ 5,000억 | +5점 |
| ≥ 3,000억 | +2점 |
| 1,000~3,000억 | -2점 |
| < 1,000억 | -5점 |

#### 1-4. 고점 대비 되돌림 페널티 (-3 ~ 0점)

최근 30일 고가 대비 현재가 하락폭.

| drawdown | 점수 |
|----------|------|
| ≥ 20% | -3점 |
| ≥ 15% | -2점 |
| ≥ 10% | -1점 |
| < 10% | 0점 |

#### 1-5. 연속 상승일 보너스 (0-5점)

최근 5일 중 연속 상승(종가 기준) 일수.

| 연속 상승 | 점수 |
|----------|------|
| ≥ 4일 | +5점 |
| ≥ 3일 | +3점 |
| ≥ 2일 | +1점 |
| < 2일 | 0점 |

**Base Score = min(max(합산, 0), 25)**

---

### 2. Whale Score (0 / 15 / 30점) — 매수고래 감지 보너스

고래 감지(`advancedIndicators.detectWhale`)에서 **매수고래(🐋)**가 발견된 경우에만 가점.
매도고래(🐳)는 가점 없음 (별도 감점은 Signal Adjustments에서 처리).

| 조건 | 점수 |
|------|------|
| 매수고래 미감지 | 0점 |
| 매수고래 감지 + 확인 조건 미충족 | +15점 (미확인 고래) |
| 매수고래 감지 + 확인 조건 1개+ 충족 | +30점 (확인된 고래) |

**확인 조건** (하나 이상 충족 시 "확인됨"):
1. `escape.detected === true` — 탈출 속도 달성
2. `asymmetric.signal`에 '강한 매수세' 포함 — 비대칭 매수세 (ratio > 1.5)
3. `volumeAcceleration.trend`에 'acceleration' 포함 — 거래량 가속 패턴

---

### 3. Momentum Score (0-30점) — `calculate5DayMomentum()`

D-5일 vs D-0일(현재) 비교로 "지금 막 시작되는" 종목을 포착한다.
3개 서브 컴포넌트의 합산 후, **당일 급등 페널티** 적용.

#### 3-1. 거래량 가속도 (0-15점) — `analyzeVolumeAcceleration()`

30일 데이터를 4개 구간으로 나눠 점진적 거래량 증가 패턴을 감지.

```
구간: Recent(D-0~D-4) / Mid(D-5~D-9) / Old(D-10~D-19) / Oldest(D-20~D-29)
각 구간 평균 거래량 계산 후 비율 비교:
  recentVsMid = avgRecent / avgMid
  midVsOld    = avgMid / avgOld
  oldVsOldest = avgOld / avgOldest
```

| 조건 | 점수 | trend |
|------|------|-------|
| recentVsMid > 1.1 && midVsOld > 1.1 && oldVsOldest > 1.0 | 15점 | strong_acceleration |
| recentVsMid > 1.1 && midVsOld > 1.0 | 11점 | moderate_acceleration |
| recentVsMid > 1.1 | 7점 | weak_acceleration |
| recentVsMid > 1.0 && midVsOld > 1.0 | 4점 | mild_acceleration |
| 그 외 | 0점 | flat |

#### 3-2. 연속 상승일 보너스 (0-10점)

최근 5일 중 연속 상승일 수 (Base Score의 연속상승과 별도 계산).

| 연속 상승 | 점수 |
|----------|------|
| ≥ 4일 | 10점 |
| ≥ 3일 | 7점 |
| ≥ 2일 | 4점 |
| < 2일 | 0점 |

#### 3-3. 기관 진입 가속 (−2 ~ +5점) — `calcInstitutionalEntryScore()`

D-5일 시점과 D-0일(현재) 시점의 기관 순매수 일수를 비교.

| 조건 | 점수 | 의미 |
|------|------|------|
| D-5: 0일 → D-0: ≥ 3일 | +5 | 신규 진입 (최강) |
| D-5: 0일 → D-0: ≥ 1일 | +3 | 진입 시작 |
| D-0 > D-5 && D-0 ≥ 3일 | +4 | 가속 중 |
| D-0 > D-5 | +2 | 증가 |
| D-0 < D-5 | -2 | 감소 (페널티) |
| 그 외 | 0 | 변화 없음 |

#### 3-4. 당일 급등 페널티 — `calculateDailyRisePenalty()`

전일 대비 당일 급등 종목에 Momentum Score 감점 (이미 급등한 종목 필터링).

```
closeChange = ((오늘 종가 - 어제 종가) / 어제 종가) × 100
highChange  = ((오늘 고가 - 어제 종가) / 어제 종가) × 100
```

| 조건 | 페널티 | 근거 (90일 데이터) |
|------|--------|-------------------|
| closeChange ≥ 20% | -10점 | 73%승률, +29.5%max (상한가 모멘텀) |
| highChange ≥ 20% (종가 미달) | -20점 | 장중 급등 후 pullback = 매도 압력 |
| closeChange ≥ 15% | -15점 | 56%승률, +2.7%final (최위험 구간) |
| highChange ≥ 15% | -15점 | 장중 급등 위험 구간 |
| closeChange ≥ 10% | -5점 | 72%승률, +11.9%max (양호 구간) |
| closeChange ≤ -10% | -20점 (급락) | |
| closeChange ≤ -5% | -10점 (하락) | |
| 그 외 | 0점 | |

페널티 적용: `momentumScore = max(0, momentumScore + penalty)`

---

### 4. Trend Score (0-15점) — `calculateTrendScore()`

30일 장기 추세에서 점진적 거래량 증가 패턴을 감지.
내부적으로 `analyzeVolumeAcceleration()`을 재사용하여 0-15점 범위로 캡.

(Momentum의 거래량 가속도와 동일 함수 사용, 별도 호출. Trend Score에서는 max 15점으로 cap)

---

### 5. Signal Adjustments — 최종 점수 가감

rawScore 합산 후 개별 신호에 따라 가감.

| 신호 | 점수 | 조건 | 근거 |
|------|------|------|------|
| 탈출 속도 달성 | +5 | `escape.detected === true` | 승률 100%, 평균 수익 +23.58% |
| 윗꼬리 과다 | -10 | `escape.signal`에 '윗꼬리 과다' 포함 | 승률 66.7%, 평균 수익 +0.83% |
| 매도고래 3일 내 | -10 | 매도고래(🐳) chartData 인덱스 ≤ 3 | 최근 대량 매도 압력 |

**최종 점수**: `Math.min(Math.max(totalScore, 0), 100)`

---

### 6. 등급 판정 — `getRecommendation()`

과열 판정이 최우선, 이후 점수 기준 등급 부여.

**과열 판정** (`detectOverheatingV2`):
```
RSI(14) > 85 AND 20일 이격도 > 120 → 과열 (점수 무관)
이격도 = (현재가 / 20일 이동평균) × 100
```

| 등급 | 점수 | 의미 |
|------|------|------|
| ⚠️ 과열 | RSI>85 AND 이격도>120 | 과열 경고 (점수 무관) |
| S+ | ≥ 90점 | 최상위 매수 |
| S | 75-89점 | 최우선 매수 |
| A | 60-74점 | 적극 매수 |
| B | 45-59점 | 매수 고려 |
| C | 30-44점 | 관망 |
| D | < 30점 | 비추천 |

---

### 7. TOP 3 선별 — `selectSaveTop3()`, `selectAlertTop3()`

텔레그램 알림에 포함할 상위 3개 종목 선별.

**필터**: (매수고래(🐋) OR 기관≥3일 OR 외국인≥3일) + 과열 등급 아님 + `|등락률| < 25%` + `이격도 < 150` + `총점 ≥ 45`

**정렬** (v3.87, sg→inst→band 전략): 수급등급 1차 → 기관매수일 2차 → 스윗스팟 구간 3차. (tier1 시총 필터 없음)

> **v3.94: 정렬 구현은 `backend/top3Ranking.js` 단일 출처.** 세 곳에 흩어져 있었고
> `weekly-diagnostic.js`는 `total_score` 내림차순이라는 제3의 기준을 쓰고 있었다.
> 스윗스팟은 **비단조**(50-59 > 90+)라 점수 정렬과 순서가 뒤집힌다 — 실측 57%의 날에
> 진단의 TOP1이 실제 🥇와 달랐다. **"TOP1"을 다루는 분석 코드는 반드시
> `resolveTop3Order()`를 쓸 것** (저장된 `top3_rank` 우선, 없으면 v387 재구성).
> `total_score`로 정렬하면 안 된다.
1. **수급등급(sg)**: 외인≥2d 단독(5) > 쌍방≥2d(4) > 기관≥2d(3) > 외인≥1d(2) > 고래만(1)
2. **기관매수일**: 내림차순
3. **스윗스팟 구간**: 50-59점(1) > 60-69점(2) > 80-89점(3) > 90+점(4) > 70-79점(5) > 45-49점(6)

> **⚠️ v3.94: 이 근거는 오염된 입력 위에서 산출됐다.** 504개 조합 탐색이 쓴
> `institution_buy_days`/`foreign_buy_days`가 방향 버그(가장 오래된 날부터 스트릭을 셈)로
> 계산된 값이었다. 재검증(`scripts/revalidate-supply-sort.js`, 2026-05-22~07-16, 28일/78건)에서
> **올바른 수급 기준 v387의 TOP1 알파는 +0.02%p로 사실상 0** (오염값 기준으로는 +1.58%p로
> 좋아 보였다). 단 n=23일·KOSPI −13.4% 단일 폭락 구간이라 **기각도 확정도 불가**.
> 올바른 수급 이력이 5월 하순부터만 존재하므로 **전수 재탐색은 데이터 축적 후**에 가능하다.
> 그때까지 v3.87은 "관성으로 유지 중이며 근거는 미검증" 상태로 취급할 것.

**근거** (v3.87, 2026-05-05): 504개 3키 정렬 조합 전수 탐색(n=58, D+1→D+10). sg→inst→band가 승률 71%로 최상위. 현재 전략(v376NT, band→sg→score)은 95위/504개, 승률 66%. 손실 발생 시 손실평균 -8.04% vs 현재 -7.24%로 약간 크나 5%ile(-15.49%) 동일. 오라클 분석에서 실제 최고수익 종목의 81%가 고래, 66%가 50-59구간으로 수급 신호가 핵심임 확인.

**시총 플로어 + 레짐 조건부** (v3.90~3.92): 정렬 직전 `applyMomentumCapFloor()` 적용.
- `detectMarketRegime()`: 직전 10거래일 (KOSPI−KOSDAQ) 누적 스프레드 <0 **AND** KOSPI 10일 누적 >0 → 'broad'(플로어 OFF), 그 외 'momentum'(플로어 ON). 하락장의 spread<0은 위험회피이지 소형주 랠리가 아님(v3.92).
- momentum 레짐: 5조+ 우선 → 3개 미달 시 1조+ 폴백 → **그래도 없으면 무픽(빈 TOP3)**. 소형주 원본 폴백은 v3.92에서 제거(폴백 픽 나노캠텍 -19.1% vs 자연 무픽일 6/23이 -8.9% 폭락일).
- 레짐은 save 모드에서 `market_regime` 컬럼으로 저장, alert 모드는 DB값 사용.

---

### 점수 계산 예시

**예시 1: 확인된 고래 + 강한 모멘텀**
```
Base:     15점 (거래량 1.5배=8 + VPD 1.2=4 + 시총 5000억=5 + 되돌림5%=0 + 연속2일=1 → cap 25 → 15)
Whale:    30점 (매수고래 + 탈출속도 확인)
Momentum: 22점 (가속15 + 연속상승3일=7 + 기관새진입=3 → 25, 급등패널티 -3 → 22)
Trend:    8점  (moderate acceleration)
Signal:   +5점 (탈출속도)
────────────────────────────
총점: 15+30+22+8+5 = 80점 → S등급
```

**예시 2: 고래 없음 + 급등 종목**
```
Base:     12점 (거래량 4배=2 + VPD 0.3=1 + 시총 2000억=-2 + 되돌림3%=0 + 연속4일=5 → 6)
Whale:    0점  (고래 미감지)
Momentum: 0점  (가속7 + 연속4일=10 + 기관0=0 → 17, 급등패널티(종가+12%)=-15 → 2 → max(0,2)=2)
Trend:    4점  (mild acceleration)
Signal:   -10점 (윗꼬리 과다)
────────────────────────────
총점: 12+0+2+4-10 = 8점 → D등급
```

---

## 📈 v2 스코어링 (데이터 기반, 병렬 비교 중)

**v3.37에서 추가.** 116개 종목/30일 실제 수익률 상관관계 분석 기반 재설계. v1과 병렬 계산되어 DB에 `total_score_v2`, `is_top3_v2`로 저장.

```
v2 Total(0-100) = Base(0-15) + Whale(0/15/30) + Supply(0-25) + Momentum(0-20) + Trend(0-10) + SignalAdj
```

### v2 설계 근거 (상관관계 데이터)

| 지표 | 수익률 상관계수 r | v1 배점 | v2 배점 | 변경 사유 |
|------|-----------------|---------|---------|----------|
| 기관+외국인 합산 | **+0.21** | 0-5 (기관진입가속만) | **0-25** (Supply) | 최강 알파, 쌍방수급 94.7% 승률 |
| 연속 상승일 | +0.12 | 0-15 (중복) | 0-12 | 양의 상관 유지, 중복 제거 |
| RSI 50-70 존 | +(zone) | 0 | 0-5 | 63.4% 승률 구간 |
| 거래량 비율 | -0.04 | 0-8 (전체) | 0-6 (스윗스팟) | 1.0-1.5x만 고수익 |
| 거래량 가속 | **-0.10** | 0-30 (중복) | 0-10 | 음의 상관, 대폭 축소 |

### v2 컴포넌트 상세

**Base(0-15)**: 거래량 스윗스팟(0-6, 1.0-1.5x최적) + VPD(0-5) + 시총(-3~+4)
**Supply(0-25)**: 기관매수일(0-10) + 외국인매수일(0-8) + 쌍방보너스(0-7)
**Momentum(0-20)**: 연속상승(0-12) + RSI존(0-5) + 기관진입가속(0-3) + 급등페널티
**Trend(0-10)**: 장기 거래량 가속도 (v1의 15점→10점 축소)
**Whale, SignalAdj**: v1과 동일

### v2 TOP3 선별

**필터**: (기관 ≥ 1일 OR 외국인 ≥ 1일 OR 매수고래) + 비과열
**정렬**: v2 총점 내림차순 → 상위 3개

---

## 🌏 해외 지수 기반 시장 방향 예측 (Overnight Predictor)

**v3.47에서 추가, v3.60에서 선물 로직 및 밴드 최적화.** 전날 미국장 마감 데이터 + 선물 데이터를 기반으로 가중 스코어를 계산하여 한국 시장 당일 방향을 예측한다.

### 모듈: `backend/overnightPredictor.js`

**데이터 소스**: Yahoo Finance chart API v8 직접 호출 (API 키 불필요, Vercel 서버리스 호환)

### 가중치 (DEFAULT_WEIGHTS) — 12개 팩터

다중공선성 제거 후 독립적 정보만 유지. KOSPI200F 야간선물이 가장 최신 데이터(~06:00 KST)를 반영하므로 최대 가중치 부여.

| 구분 | 티커 | 이름 | 가중치 | 비고 |
|------|------|------|--------|------|
| 선물 | KOSPI200F | 코스피200선물 | +0.20 | KIS API (정규/야간), 만기일 자동 롤오버 |
| 선물 | KOSDAQ150F| 코스닥150선물 | +0 | KIS API (정규/야간), 관측용 |
| 선물 | ES=F | S&P500 선물 | +0.10 | 장후 최신 |
| 선물 | NQ=F | 나스닥 선물 | +0.11 | 기술주 선행 |
| 선물 | HG=F | 구리 선물 | +0.07 | 경기 선행지표 |
| 선물 | GC=F | 금 선물 | +0.08 | |
| 현물 | ^SOX | SOX 반도체 | +0.18 | 삼성/하이닉스 연동 |
| 현물 | ^VIX | VIX 공포 | -0.10 | 역상관 |
| 현물 | USDKRW=X | 달러/원 | -0.04 | 원화 약세 = 하락 |
| 현물 | ^TNX | 미국10년물 | 0 | r≈0, 관측용 |
| 현물 | ^N225 | 닛케이 | 0 | 18h 시차, 관측용 |
| 현물 | EWY | 한국ETF | 0 | 관측용 (KOSPI200F와 중복) |
| 현물 | CL=F | WTI 원유 | -0.11 | |

**제거됨** (다중공선성): ^GSPC(ES=F r=0.96), ^IXIC(NQ=F r=0.99), ^DJI(^GSPC r=0.84), DX-Y.NYB(USDKRW=X r=0.56), ^KS200(한국장 시간대 지수)

**양의 가중치(+)**: 해당 지수 상승 → KOSPI↑ (동행)
**음의 가중치(-)**: 해당 지수 상승 → KOSPI↓ (역행). 예: VIX -10%는 VIX가 오르면 KOSPI가 내린다는 의미

### 스코어 계산 (z-score 정규화)

```
z-score(ticker)      = (변동률 - 60일평균) / 60일표준편차
기여도(contribution) = z-score × 가중치
스코어(score)        = Σ(모든 기여도)
```
- 10일 미만 데이터 시 raw 변동률 × 가중치로 fallback
- **z-score 정규화 및 아웃라이어 댐핑 (v3.60)**:
    - z-score 정규화로 변동성 큰 지표(VIX 등)의 과대 대표 문제 해결.
    - **아웃라이어 클램핑**: 개별 팩터의 z-score를 ±3.0σ 범위로 제한하여 특정 지표(예: 유가 폭등)가 전체 예측을 독점적으로 왜곡하는 현상 방지.
    - 변동성 데이터 미충분 시 raw 변동률 ±10% 클램핑.

| 스코어 | 신호 | 이모지 |
|--------|------|--------|
| ≥ +1.4 | strong_bullish | 🔴🔴 |
| +0.15 ~ +1.4 | mild_bullish | 🔴 |
| -0.4 ~ +0.15 | neutral | ⚪ |
| -2.0 ~ -0.4 | mild_bearish | 🔵 |
| < -2.0 | strong_bearish | 🔵🔵 |

> **한국 관례(빨강=상승, 파랑=하락)를 따른다.** 서구 관례(초록=상승)와 반대이므로 주의.
> 정의는 `overnightPredictor.js`의 `SIGNAL_TABLE` 한 곳뿐이며, 임계점(1.4/0.15/-0.4/-2.0)도 여기서 관리.

임계점은 54건 적중률 시뮬레이션 기반 재조정 (2026-04-06). neutral 구간 축소(-0.8→-0.4, +0.2→+0.15)로 기존 0% → 80% 적중률 개선. flat 판정 ±0.2% → ±1.0% 완화. direction_lean 모드(neutral도 score 부호 방향 적중 인정)

**VIX 스파이크**: VIX 변동 ≥ +15% → 별도 경고

### 예측 KOSPI 범위 (OLS 회귀 기반)

EWMA 가중 OLS 회귀로 score→KOSPI 변동률 관계를 모델링:
```
effectiveScore = |score|>2 ? sign×(2+√(|score|-2)) : score  // 극단값 sqrt 감쇠
center         = clamp(slope × effectiveScore + intercept, ±5%)
// 밴드 폭 최적화 (v3.60): ±0.67σ (약 50% 확률 범위 / IQR 수준)
expectedChange = { min: max(center - 0.67×σ, -8%), max: min(center + 0.67×σ, 8%) }
estimatedKospi = previousKospi × (1 + expectedChange / 100)
```
- `DEFAULT_REGRESSION = { slope: 0.78, intercept: 0.77, sigma: 3.44 }`
- 20일+ 데이터부터 `getRegressionParams()`로 EWMA(λ=0.94) 가중 OLS 회귀 동적 보정
- 클램핑: slope [0.1, 2.0], intercept [-3, 3], sigma [1.5, 4.0]
- center ±5% 클램핑, 최종 변동률 ±8% 클램핑 (서킷브레이커 수준 초과 방지)

### 가중치·회귀·z-score 자동 보정

- 10일 미만: raw 변동률 사용, 20일 미만: `DEFAULT_WEIGHTS`/`DEFAULT_REGRESSION` 사용
- 10일 이상: `getFactorVolatility()` — 팩터별 60일 mean/std → z-score 정규화
- 30일 이상(가중치): 각 팩터와 KOSPI 개장 변동률의 피어슨 상관계수 → 부호 보존, 절대값 비례 → 합계 1.0 정규화 (v3.55: 60일→30일 완화)
- 20일 이상(회귀): score→KOSPI 종가 변동률 EWMA 가중 OLS 회귀 → slope/intercept/sigma 산출
- **야간선물 캐시 시스템 (v3.62, v3.64 수정)**:
    - 04:55 KST cron (`night-futures` 모드): 마켓코드 `CM`(야간선물) + 정규선물 코드(10100000/10600000)로 야간선물 종가 조회 → Supabase 캐시 저장. `CM`은 장 마감 후에도 야간선물 종가를 유지하므로 시간에 무관하게 조회 가능.
    - 08:00 KST alert 모드: `loadNightFutures()`로 캐시 우선 로드 → 유효 데이터 있으면 정규선물 대신 사용.
    - 캐시 무효: 날짜 불일치, failed, change=0 → 정규선물 fallback.
- **선물 롤오버 (v3.60)**:
    - 만기일 당일 00:00 KST부터 차근월물(6월/9월/12월/3월) 자동 조회.
    - 정규 선물 시세가 0이거나 stale할 경우 CME/Eurex 야간 선물 코드(A01/A06) 자동 추적.
- 팩터 수 변경 시 캐시 자동 무효화

### 팩터 신뢰도

- 데이터 수집 실패한 팩터를 `failed` 플래그로 추적
- `reliability` = 유효 팩터 수 / 활성 팩터 수 × 100%
- 프론트엔드: 100% 미만 시 경고 표시 (70% 미만 빨간, 이상 노란)
- 스크리닝 탭: 하락/강한하락 예측 시 상단에 경고 배너 표시

### AI 해석 (브리핑) 모델과 실패 기록 (2026-12-06)

- `generateAiInterpretation()` 모델 순서: `gemini-2.5-flash` → `2.5-flash-lite` → `3.5-flash-lite` → `3.1-flash-lite` (무료 한도는 모델별). 모두 실패하면 규칙 문구(`generateRuleBriefing`).
- **2026-12-06 이전엔 `2.5-pro`·`2.0-flash` 가 404(퇴역)** 라 첫 모델이 한 번만 실패해도 규칙 문구로 떨어졌다 — 규칙 문구 비율 6월 38%·9월 47%·**10월 80%**·11월 43%.
- 시도 기록은 `overnight_predictions.ai_meta` = `{ at, model(성공 모델|null), errors:[{model,status,msg}] }` (`supabase-ai-meta.sql`). 한도 초과 빈도 = `errors[].status == 429` 를 세면 된다. 그 전 행은 저장된 문장으로만 구분 가능(규칙 문구는 "주요 영향 요인은 …입니다." 포함).
- 같은 `GEMINI_API_KEY` 를 월가 시각(`streetViews`, 매크로 09:07)·테마 레이더(월 1회)도 쓴다. 둘 다 08:00 브리핑보다 뒤라 브리핑 한도를 먼저 쓰지 않는다.

### 적중률 추적

- **save 모드 (16:10 KST)**: `updateActualResult()` 호출 → KOSPI/KOSDAQ 실제 변동률 + hit 판정
- **hit 기준**: 예측 방향(bullish→up, bearish→down, neutral→flat) 일치 여부
- `overnight_predictions` 테이블에 기록, 누적 적중률 조회
- **시가/장중 분리 적중률 (2026-11-15)**: `getAccuracy().track` = 최근 60거래일, 점수 부호 vs ① 시가 갭(전일 종가→시가) ② 장중(시가→종가). 첫 측정 167일: 시가 76% / 장중 45% — **해외 신호는 시가 갭만 맞히고 장중은 못 맞힌다.** 그래서 신호별 고정 안내문(`guidance`, "모멘텀 전략 유효, 분할 매수 구간" 등)과 스크리닝 탭 하락 배너의 고정 문구를 **삭제**하고, 이 숫자를 전망 카드·하락 배너·텔레그램 alert에 표시한다. 고정 문구를 다시 넣지 말 것(사용자 원칙: 데이터로 갱신되지 않는 문구는 쓰지 않는다).

### 히스토리 차트

- `getRecentHistory(previousKospi)`: 최근 30일 예측 데이터 + KOSPI 절대 지수 역산
- KOSPI 절대 지수: 최신 전일 종가에서 역방향으로 변동률 적용하여 30일간 근사 종가 계산
- 각 날짜에 `expectedChange` (스코어 기반 예측 범위) 포함
- 프론트엔드: Canvas 기반 꺾은선 차트 (예측 스코어 파란 선 + KOSPI 실제 회색 선 + 적중/미적중 점)
- 툴팁: 예측 스코어, 예측 범위(%), 예측 KOSPI 지수, 실제 변동률, 실제 KOSPI 종가, 적중여부

### 캐시 무효화 조건

1. 캐시된 factors가 모두 0 (API 실패) → 재조회
2. 캐시된 factor 수 ≠ 현재 DEFAULT_WEIGHTS 수 (팩터 구성 변경) → 재조회

### 데이터 흐름

```
04:55 KST (night-futures 모드):
  saveNightFutures() → getKospi200FuturesPrice() / getKosdaq150FuturesPrice() → Supabase 캐시

08:00 KST (alert 모드):
  fetchAndPredict() → loadNightFutures(캐시) + Yahoo Finance × 11개
  → 가중 스코어 계산 → OLS 회귀 예측 범위 → Supabase 저장 → 텔레그램 전송

16:10 KST (save 모드):
  updateActualResult() → KOSPI/KOSDAQ 실제 변동률 기록 → hit 판정

프론트엔드 (prediction API):
  fetchAndPredict() (캐시) → prediction + history 반환 → 전망 카드 + 차트
```

---

## 🧭 시장 흐름 탭 (2026-11-15, 2026-11-16 개정)

첫 탭 이름을 `🌏 오늘의 시장 전망` → **`🌏 시장 흐름`**으로 바꿨다. 위쪽은 기존 해외 지수 기반 **시가 전망**(탭을 열면 자동 로드 — 2026-11-16부터, 실패 시에만 '다시 불러오기' 버튼), 아래에 `MacroPanel`(index.html)이 붙는다. 맨 위 요약 칩은 아래 칸의 숫자에서 만든다.

| 칸 | 내용 | 출처 |
|---|---|---|
| 🏦 연준 | 기준금리·다음 FOMC(KST)·올해 남은 회의, 점도표 경로(+**연준 원문 SEP 링크** `fomcprojtabl{회의 둘째 날}.htm`), 단기물 사다리(3·6개월·1·2년 vs 기준금리 중간값), 10년물, 근원 PCE·CPI(전년비 + **3개월 연율**)·실업률과 점도표 전망 | FRED, federalreserve.gov FOMC 일정 |
| 🏦 (연준 칸 안) 시장 반영 경로 | 연방기금 선물(CBOT ZQ, Yahoo `ZQ{월}{yy}.CBT`)로 회의별 반영 bp·회의 후 금리(CME FedWatch 방식), 점도표 올해 말과 비교 | Yahoo + FRED `DFF` |
| 📰 월가 흐름 | 미국 시장 기사 **제목**에서 **급증 키워드**(직전 4주 대비 급증한 단어 + 대표 제목), 주제(AI 회의론·반도체·금리·실적·대형 상장·무역·정치·유가·신용)별 최근 7일 비중 vs 직전 4주, 주별 비중(12주), 하락어 비중(7일 이동), 주제별 대표 제목, 같은 기간 SOX·KOSPI | Google 뉴스 미국판 → `macro_snapshot` `street_flow` |
| 🛰️ 영어 위키 급증 → 네이버 검색 (2026-12-06 '해외 성장 → 국내'에서 이름 변경) | 영어 위키 월간 조회수가 꾸준히 커지기 시작한 대상(게임·소프트웨어·AI·기업·밈·음식, 후보 1.4만) 중 최근 12개월 신호와 국내 네이버 검색 상태(국내 아직 / 국내 증가 n개월 뒤 / 국내가 먼저), 과거 신호의 국내 증가율·국내 선행률·평상시율(분야별, 매달 다시 계산). `?view=radar` 로 따로 받는다 | 위키미디어 + 위키데이터 + 네이버 데이터랩 → `macro_snapshot` `theme_radar` (월 1회) |
| 🗽 월가 시각 | 해외 기사 **제목**에서 기관·대상·방향·수치를 뽑아 사건 단위로 묶은 표(최근 60일), 대상별 집계 | Google 뉴스 미국판 → `street_views` |
| 🔁 국면 | 미 10년물 주간 변화 vs KOSPI·S&P 주간 수익의 13주 상관(최근 3년 추이, **5% 유의 경계 ±0.55** 표시), 금리 급등 구간(13주 +0.75%p)의 동안/이후 13주, 연도별 표 | FRED + Yahoo |
| 🏭 업종 흐름 | KRX 업종지수 + **직접 구성 바구니**(2차전지·조선·방산·원전·전력기기, 대표 종목 동일가중·Yahoo 수정주가) 1·3개월과 코스피 대비 1·3개월, 미국 업종 ETF(SPY 대비) | KRX OpenAPI + Yahoo |
| 🧲 민감도 | 업종·바구니 주간 수익을 미 10년물(+0.1%p)·SOX(+1%)·원/달러(+1%)에 회귀한 기울기(52주), 굵게 = 5% 유의. **내 종목 넣어 보기**(`?view=sens&codes=`, market_flow_daily 주간 종가 ≈25주) | KRX + FRED + Yahoo |
| 📅 일정 | FOMC, 미 CPI·PCE·고용 발표(FRED 일정표, 미 중부시각→KST), 분기 선물·옵션 만기, 6·12월 정기변경 적용일, **공모주 1·3개월 보호예수 해제일**·상장 첫 달·상장 예정 | FRED·연준·KRX·DART |
| 🏛️ 정책 | 정책 사건 표(반응·+5·+20일, 이어감/되돌림), 최근 2주 기사(한국 정책·국가자본주의·연준) | `policy_events` + Google 뉴스 RSS |

- 수집 `scripts/collect-macro.js`(`--dry`, `--dry --out=파일`, `--dry --only=fed,regime,sectors,sens,calendar,news,street`), 워크플로 `.github/workflows/macro.yml` **매일 09:07 KST**(KRX 전일치가 08시 무렵 공표되므로). 첫 실행은 캐시를 채우느라 7~8분.
- 테이블 `supabase-macro.sql`: `macro_snapshot`(id = fed/regime/sectors/sensitivity/calendar + 내부 캐시 `krx_weekly`·`ipo_cache`·`street_cache`, jsonb), `policy_news`, `policy_events`, `street_views`. 읽기 API는 내부 캐시를 내보내지 않는다.
- 읽기 `GET /api/screening/prediction?view=macro|sens` → `api/_macroView.js` (함수 한도 때문에 prediction 핸들러에 얹음). 공용 계산은 `backend/macroShared.js`(뉴스 거르기·묶기, 주간 회귀·유의 경계).
- **문구 원칙**: 국면 문구는 상관과 **표본 수에서 계산한 5% 유의 경계**로 만든다(13주 ≈ 0.55. 예전 ±0.2 고정 문턱은 잡음을 방향으로 단정했다). 주 단위 방향과 13주 누적 방향이 다르면 그렇게 적는다. 정책 사건의 '이어감/되돌림'은 +20일 초과의 부호로 계산. 고정 해설·매매 권고를 넣지 말 것.
- **정렬 주의**: KOSPI 금요일 종가는 미국 금요일 장 전에 정해진다 → KOSPI 쌍(국면·민감도)은 미국 **목요일** 금리·SOX와 짝짓는다. FRED 금리는 하루 늦게 올라온다.
- **데이터 함정 (2026-11-16 점검에서 발견)**:
  - 점도표 물가 전망은 **근원 = `JCXFEMD`**, 헤드라인 = `PCECTPIMD`. 예전엔 근원 PCE 옆에 헤드라인 전망을 붙이고 있었다.
  - **2025-10 CPI는 미 정부 셧다운으로 발표되지 않았다** → 2026-10 전년비 계산 불가. 화면은 사유와 3개월 연율을 같이 보여준다(2026-11 지표부터 정상).
  - **`KRX 2차전지 TOP 10`은 KRX OpenAPI에 없다**(조선·방산·원전도 없음). 응답에 없는 지수는 `sectors.kr.missing`으로 화면에 표시된다.
  - 공모 상장 판별: Supabase `disclosures`는 상장사(Y/K) 공시만 수집해서 **상장 전 회사의 증권신고서가 없다**. DART `list.json`을 `pblntf_detail_ty=C001`로 **corp_cls 없이** 조회한다(DART의 corp_cls는 '현재' 구분이라 이미 상장한 회사는 E가 아니라 K/Y). 공모 상장 = KRX 첫 등장 종목 중 상장 0~45일 전 `[발행조건확정]증권신고서(지분증권)`이 있는 것(LOCKUP_VERDICT와 같은 정의). 워크플로에 `DART_API_KEY` 필요.
  - 코스피 전체 대상 정책 사건은 절대수익이면 시장 흐름을 정책 효과로 센다 → **대만 가중지수(`^TWII`) 대비**.
- 근거 측정(2026-11-15): 정책 발표 후 20일 추세가 이어진 건 6/12(동전 던지기), 금리-주가 주간 상관은 국면 따라 부호가 바뀜(2010~21 대부분 +, 2022~24 −). 보호예수 해제 회피는 LOCKUP_VERDICT(2026-11-11) 통과 규칙.
- **월가 시각** (`backend/streetViews.js`, 2026-11-16):
  - 규칙 먼저: 기관 사전 + 대상 사전(kospi/korea/asia/spx/ndx/samsung/hynix/memory/fed/krw) + 동사(상향/하향/유지/수치 제시/강세·약세, 연준은 인상/인하/동결) + 숫자. 기관이 나온 자리부터 절 경계(`;` `—` `, and`)까지를 한 구간으로 본다.
  - 규칙이 기관·대상은 찾았는데 방향을 못 정한 제목만 Gemini(하루 1회, 최대 40건)로 넘긴다. AI 결과는 **사전에 있는 기관·대상이고, 상향·하향·유지·인상·인하는 제목에 그 동사가 있고, 수치는 제목 원문에 있는 것만** 통과(연도는 수치로 안 받음). 한 번 물은 제목은 `macro_snapshot` `street_cache`에 30일 캐시.
  - 제외: 한국 매체 영문판(`KR_OUTLET`), 자동 생성·SEO 매체(`JUNK_OUTLET`), "Goldman Sachs stock…"처럼 은행 자체 주가 기사.
  - 묶기: 같은 기관·대상에서 상향/하향·연준 방향은 같은 방향끼리, 유지·제시·강세·약세는 서로 같은 보고서로 보고 10일 안이면 한 행. 대표 기사는 수치가 제목에 있는 것 → 매체 순위(Bloomberg·Reuters·CNBC…).
  - **본문은 받지 않는다**: Bloomberg·WSJ·FT는 유료벽, MarketWatch는 robots 전면 차단. Google 뉴스 링크를 원문 주소로 푸는 비공개 엔드포인트 호출은 쓰지 않는다(링크는 브라우저에서 원문으로 넘어간다).
  - 목적은 쌓아서 나중에 채점하는 것. **채점 기준은 `STREET_VERDICT.md`에 사전 등록**(정본 `scripts/street-verdict.js` 상수 + `streetViews.PRICE`). 판정은 2027-05-17 이후·묶음 30개 이상에서 1회, 그 전엔 `--status`만. `--power`/`--placebo`는 실제 결과를 쓰지 않는 기준 시험(무작위 날짜·효과 주입). 2026-11-16 이전 기록은 없다.
  - 행마다 `ref_date/ref_level`(첫 기사 직전 마감 종가)과 `implied_pct`(목표치 상승여력), `first_pub`(진입 시점 결정용)을 채운다.
  - 화면: 대상별 최근 2주 vs 그 전 2주, "말과 돈"(외국인 순매수 KOSPI·삼성·하이닉스 60거래일 막대 + 의견 표시, `macro_snapshot` `flows`, SQL 함수 `frgn_market_daily(from, to)` — anon 3초 제한 때문에 30일씩 호출), 의견 뒤 외국인 순매수 합계.
- **월가 흐름** (`backend/streetFlow.js`, 수집 `scripts/collect-street-flow.js`, 워크플로 `street-flow.yml` **07:00 KST**, 2026-11-23):
  - 목적: 월가가 무엇을 걱정하고 그게 커지는지 줄어드는지. 갭 예측·매매 신호가 아니다. **방향 예측력은 검증하지 않았다** — 쌓인 뒤 필요하면 사전 등록 후 검증.
  - 월가 시각과 섞지 않는다(월가 시각은 STREET_VERDICT 채점 대상이고, 기관 목표치 수정은 시장보다 늦다 — 골드만 코스피 7,500 하향은 13주 −30% 뒤).
  - **질의는 주제 중립적인 것만**(`QUERIES`). 시범에서 'chip stocks' 질의가 반도체 비중을 부풀렸다. 질의를 바꾸면 비중 계열에 이음매가 생긴다.
  - Google 뉴스 RSS 는 질의·날짜당 최대 100건 → 바쁜 날 잘린다. **주 지표는 건수가 아니라 비중.**
  - 날짜는 **미 동부(ET)** 기준(`etDate`, DST 반영). KST 로 세면 미국 장중이 이틀로 쪼개진다.
  - **급증 키워드**(화면 맨 위, `spikes`): 사전 없이 최근 7일 제목에서 직전 4주 대비 비중이 3배 이상·6건 이상인 단어·두 단어 묶음(방향 단어·시장 일반어 제외, 작은 쪽 제목의 60% 이상 겹치면 하나). 사전 주제만으론 11/12 젠슨 황 사임이 '반도체 27%' 속에 묻혀서 추가. 주제 비중 표는 그 아래 보조.
  - 급증 키워드 묶기(2026-11-23): 종목코드는 회사 이름으로 바꿔 센다(`TICKER_ALIAS` — ANT→Anthropic 등). 같은 고유명사가 든 키워드는 한 줄로 묶고(`Anthropic (debut · IPO)`, 건수·배수는 묶은 제목 합집합으로 다시 계산), 두 단어 묶음은 구두점을 넘지 않는다('Nvidia Earnings, Anthropic IPO' → 'earnings anthropic' 방지). 고유명사가 서로 다른 줄끼리는 제목이 겹쳐도 지우지 않는다(한 제목에 두 사건이 같이 나온다).
  - 저장: `street_flow`(공개, 일별 집계 `days` 182일 — API 는 `days` 를 빼고 보낸다), `street_flow_cache`(내부, 최근 36일 제목 원문 — 링크는 8일치만). 원문이 있는 날은 매번 다시 세므로 사전을 고치면 최근 36일은 새 기준, 그 전은 옛 기준 — 사전 변경 후엔 `--backfill=56` 으로 다시 채울 것.
  - 매일 최근 4일(UTC 날짜 창)을 다시 받아 합친다(요청 25번). 최초·사전 변경 시 `workflow_dispatch` backfill=56(요청 285번, 약 4분).
- 연방기금 선물 `fed.futures.prev.w1/m1` = 같은 계약의 1주·4주 전 종가로 다시 푼 경로(수준보다 변화).
- 새 정책 사건 추가: `policy_events`에 행 추가. yahoo 대상(`target_kind='yahoo'`, `target_sym`, 선택 `bench_sym`)은 매번, KRX 업종 대상(`target_kind='krx'`, `target_sym`=KRX 지수 이름, `bench_sym`='코스피')은 d20이 빌 때까지 다음 수집 때 결과가 채워진다.
- 2027년 KRX 휴장일이 `backend/marketCalendar.js`에 아직 없다 — 2027년 초 보호예수 해제일·만기일 계산이 휴장일을 모른다. 휴장일 공지 후 추가할 것.

## 📡 API 엔드포인트

### 스크리닝
```
GET /api/screening/recommend?market=ALL&limit=10   # 종합집계 (모멘텀+방어 통합 + prediction)
GET /api/screening/analyze?codes=005930,000660      # 종목 분석 (최대 15개, 단일 프로세스 순차 처리)
```
`recommend` 응답에 `prediction` 필드 포함 (해외 시장 기반 전망 + 히스토리 차트 데이터 + reliability + scoreMethod)

### 성과 추적
```
GET /api/recommendations/performance?days=30       # 성과 조회
GET /api/recommendations/performance?momentum=true # 장중 모멘텀 분석 (v3.71)
GET /api/recommendations/update-prices             # 가격 업데이트
```

### 포트폴리오 · 무상증자 (v3.98)
```
GET /api/portfolio                   # 저PBR·저변동 포트폴리오 현황 + 성과 (?strategy=pbr_lowvol 기본)
GET /api/portfolio?strategy=ep_lowturn # E/P+저회전 (2026-10-06, 삼성·하이닉스 제외 · 벤치 KOSPI ex-2)
GET /api/portfolio?view=bonus        # 📢 무상증자 실전 신호 (대기/보유/청산/누적성적)
GET /api/portfolio?view=compare      # 📊 두 전략 같은 기간 비교 (📦 탭 맨 위 카드)
```
> 판정 경과: `node scripts/portfolio-verdict.js [--strategy=…]`. **두 전략 같은 기간 비교**: `--compare`
> (2026-11-23 — 늦게 시작한 쪽 첫 매수일부터, 두 종목 제외 KOSPI·KOSPI 대비, 주별). 계산은 `backend/portfolioCompare.js`
> 하나로 스크립트와 `?view=compare`(📦 탭 `PortfolioCompare` 카드)가 같이 쓴다. 두 전략은 시작일·벤치·비중이 달라
> 누적치를 그대로 줄 세우면 안 된다. 관측 전용이며 판정은 각 문서(`PORTFOLIO_VERDICT*.md`) 기준·기간으로만.
> ⚠️ **함수 한도(12개) 때문에 별도 엔드포인트를 두지 못한다.** 본체는 `api/_bonusView.js` —
> 언더스코어 접두라 Vercel 이 서버리스 함수로 잡지 않는다. 새 엔드포인트도 같은 방식으로.
> `POST /api/recommendations/save` 는 v3.96 에서 제거됐다(인증 없이 호출자가 준 행을 그대로 저장).
```
```

### 패턴 분석
```
GET /api/patterns                    # 성공 패턴 분석 결과
GET /api/patterns?collect=true       # 수동 패턴 수집
```

---

## 📱 텔레그램 알림 시스템

### Cron 스케줄

**Cloudflare Workers** (`C:\Users\knoww\investar-cron`, 정시 실행):

| UTC | KST | 모드 | 동작 |
|-----|-----|------|------|
| 23:00 (sun-thu) | 08:00 | alert | 실시간 스크리닝 TOP 3 알림 + 해외 전망 |
| 06:35 (mon-fri) | 15:35 | save | 결산: 스크리닝 → Supabase 저장 + 텔레그램 |

**GitHub Actions** (v3.98, 스케줄 지연 중앙 4시간 — 정시성이 필요한 일에는 쓰지 말 것):

| 트리거 | 워크플로 | 동작 |
|---|---|---|
| cron 08:50 UTC | `collect-market-flow` | 전 종목 가격·수급·거래대금 (+ KRX 시총·종가) |
| ↳ workflow_run | `portfolio` | 저PBR 리밸런싱 판단(20거래일 주기, 멱등) + KIS↔KRX 대조 |
| ↳ workflow_run | `disclosures` | DART 공시 증분 (분류 회귀 테스트를 게이트로) |
| ↳↳ workflow_run | `bonus-signals` | 무상증자 자격 판정 → **다음 거래일 지시**를 텔레그램으로. 이어서 **자사주 취득·소각 공시 요약**(`scripts/disclosure-digest.js`, 2026-11-11~, **정보용 — 두 유형 모두 판정 기각, 매매 지시 없음**. ★=시총 대비 취득 3.56%+) |
| cron | `calc-expectations` | 기대수익 통계 |
| cron 토 01:00 UTC | `financials` | 분기 재무 → `stock_financials` (2026-10-06 신설). **2026-11-26 DART 로 교체** — KIS 재무비율 API 가 2026-11-11 부터 404(종목분석 API 차단). 계산 `backend/dartFinancials.js`: 지배주주 몫 자본 ÷ (분기말 KRX 보통주 × 보통+우선 유통/보통 발행 — 자사주 차감, 비상장 전환우선주 포함), ROE = 최근 4분기 순이익 ÷ 평균 자본, 외화 공시는 분기말 환율. KIS 값은 FnGuide 값과 같고(브라우저로 navercomp.wisereport 확인). 주식수 = 분기말 × 그 뒤 분할·병합 배수(유상증자·전환은 미반영), 쓴 행도 분할 나면 다시 나눔. KIS 2026-06 대조 BPS ±5% 96.3%·순위상관 0.998·PBR 하위20% 겹침 0.97·ROE 순위상관 0.98. 있는 행은 건너뜀. 새 분기 첫 실행 DART ~9,000회(하루 한도 20,000) |
| cron 매달 5·6일 00:30 UTC | `theme-radar` | 영어 위키 급증 → 네이버 검색(`scripts/collect-theme-radar.js`, `backend/themeRadar.js`). 후보 갱신 → 조회수(**러너 1개**, 위키미디어 API 한도 IP당 초당 ~0.5회 안에서 ≈4.5시간, 못 다 받으면 actions/cache 로 6일에 이어 받음. **러너를 여러 개 띄워 한도를 나누지 말 것 — 2026-12-05 러너 20개 매트릭스로 받다가 GitHub 계정이 제한됐다**) → 검색어 보완(2026-12-06: 한국어 이름 없는 대상은 Gemini 가 낸 이름 중 **네이버 검색량이 있는 것만** 추가, 두 단어 이하 영어 제목이 일반 단어면 영어 검색어를 빼고 남는 게 없으면 '검색어 모호'로 비율에서 제외, 불법 공유·성인·도박 사이트 제외 — 제목별 결과는 `macro_snapshot` `theme_radar_ai`, 질문을 바꾸면 `AI_V` 를 올릴 것) → 네이버 → `macro_snapshot` `theme_radar`. 후보 분야에 2026-12-06 제품 모델·VR 기기·로봇 종류·의약품·상표명·암호화폐·밈코인·NFT·영상 생성 모델·상장사 추가(약 +3천). 시크릿 `NAVER_API_ID`/`NAVER_API_SECRET`(ncloud NAVER API HUB)·`GEMINI_API_KEY` 필요. **근거 판정은 불합격**(LAG_VERDICT.md, research/gtrends 브랜치: 신호 뒤 6개월 국내 증가 19.7% vs 평상시 1.8% 이지만 신호 앞 6개월에도 14.7% — 국내가 따라온다는 기준 미달). 사용자 결정으로 칸을 두되 화면에 과거 비율을 같이 보여 준다 — '해외가 먼저'라는 고정 문구를 넣지 말 것 |
| cron 00·06·12·18시 17분 UTC | `trend-daily` | 구글 트렌드 **일별 인기 검색어**(미국·한국 RSS, 회당 10건 안팎) → `trend_daily` (2026-12-04~, `supabase-trend-daily.sql`, anon 은 읽기·insert 만). **그날 안 받으면 사라지는 출처**라 테마 레이더 설계 전부터 쌓는다. 화면·신호 없음 |
| cron 일 13:00 UTC | `render-operating-state` | **주간진단 계산·저장·텔레그램** → 운영 문서 재생성 → **S3 시총 쏠림 관측**(`scripts/s3-observation.js`, 2026-10-23~, 판정 2028-10-23, `S3_OBSERVATION.md`. 관측 전용 — 매매 신호 아님) |

> `bonus-signals` 가 "내일 할 일"을 알리는 구조라 스케줄 지연이 무해하다(최악 05:25 KST, 장 시작 전).

**Vercel** (`vercel.json`, 딜레이 가능):

| UTC | KST | 모드 | 동작 |
|-----|-----|------|------|
| 19:55 | 04:55 | night-futures | 야간선물 종가 캐시 (야간장 마감 5분 전) |
| 01:00 | 10:00 | track | 장중 주가 추적 |
| 02:30 | 11:30 | track | 장중 주가 추적 |
| 04:30 | 13:30 | track | 장중 주가 추적 |
| 05:30 | 14:30 | track | 장중 주가 추적 |
| 07:05 | 16:05 | update-prices | 전체 종목 종가 업데이트 (장 마감 후) |
| 07:20 | 16:20 | post-market | 장후 통합 처리 (패턴 수집 → 기대수익 산출) |

### 추천 종목 매수 타이밍

`recommended_price` = 결산 시점의 종가. 동일 가격으로 매수 가능한 시간대:

| 시간대 (KST) | 매매 방식 | 매수 가격 | 비고 |
|-------------|----------|----------|------|
| 15:40~16:00 (당일) | 시간외 종가매매 | 당일 종가 = 추천가 | 결산 메시지 도착 ~15:35, 약 25분 여유 |
| 08:30~08:40 (익일) | 시간외 종가매매 | 전일 종가 = 추천가 | 08:00 ALERT 메시지 확인 후 매수 |
| 09:00~ (익일) | 정규장 매수 | 시가 (변동 가능) | 추천가와 다를 수 있음 |
| 16:00~18:00 (당일) | 시간외 단일가매매 | 종가 ±10% 변동 | 추천가와 다를 수 있음 |

**권장**: 당일 시간외 종가매매(15:40~16:00) 또는 익일 아침 시간외 종가매매(08:30~08:40)

### 텔레그램 웹훅 수동 명령어

| 명령어 | 모드 | 설명 |
|--------|------|------|
| `/알림` `/alert` | alert | 실시간 스크리닝 TOP 3 |
| `/추적` `/track` | track | 현재 추적 종목 주가 |
| `/결산` `/save` | save | 오늘의 결산 (장중: 메시지만, 장후: DB 저장+메시지) |
| `/도움` `/help` | - | 명령어 안내 |

**장중 가드**: `/결산`을 장중(09:00-15:30 KST)에 실행하면 DB 저장 건너뛰고 메시지만 전송. 15:40 cron이 최종 결산 처리.

---

## 🗄️ Supabase 성과 추적

### 테이블 구조
- `screening_recommendations`: 추천 종목 이력 (20개+ 지표 포함)
- `recommendation_daily_prices`: 일별 가격 추적 + 체크포인트별 거래량 (volume_t1~t4)
  - **`days_since_recommendation`은 거래일 기준** (v3.94). 추천일=0, 다음 거래일=1.
    주말/휴장일은 세지 않으므로 요일과 무관하게 D+N이 항상 존재한다.
    v3.93까지는 달력일이라 금요일 추천의 D+1(토), 수·목요일 추천의 D+10(토·일) 행이
    아예 없었고, `weekly-diagnostic`이 `pIdx[recId][k]`로 직접 인덱싱하는 탓에 해당 건이
    조용히 탈락 → active_policy(D+1→D+10) 평가가 월·화 추천(≈39%)만으로 이뤄졌었음.
    계산은 `backend/marketCalendar.js`의 `tradingDaysSince()` 하나만 사용할 것.
  - ⚠️ `performance.js` **응답**의 동명 필드는 단순 "추천 후 N일 경과" 표시용 달력일로,
    DB 컬럼과 의미가 다르다. 정책 D+N 조회는 프론트에서 `daysSince`(DB 컬럼 유래)를 쓴다.
- `expected_return_stats`: 등급×고래별 기대수익 통계 (v3.46)
- `stock_expected_returns`: 종목별 유사 매칭 기대수익 (v3.66)
- `overnight_predictions`: 해외 지수 기반 시장 방향 예측 + 적중률 (v3.47)
- `sector_outlook_stats`: 업종별 해외전망 버킷별 승률/수익률 + 모멘텀 상관계수 (v3.69)
- `market_flow_daily`: 전 상장종목 일별 수급+가격 (v3.93, "풀 밖 수급-우선 신호" 검증용. 수집: `scripts/collect-market-flow.js`, GitHub Actions 평일 17:50 KST. 스키마/설계: `supabase-market-flow.sql`)
  - **⚠️ 실사용 구간은 2026-05-22 이후뿐** (v3.94 확인). 총 97k행이지만 **2026-01~04는 하루 2~4종목**으로 사실상 비어 있다 — 백필이 실제로 닿은 범위는 5월 하순부터다("30일 백필 시드 2026-01-27~07-06"은 행수 기준 표현이라 오해 소지). KIS가 30일치만 제공하므로 **그 이전 수급은 영구 복원 불가**. 분석 시 날짜별 종목 수 ≥2,000으로 필터링할 것 (`scripts/revalidate-supply-sort.js` 참고).
  - **⚠️ v3.98: 종가는 `krx_close` 를 쓸 것.** `close`(KIS)는 권리락 이후 재수집 시 **수정주가가
    덮여** 계열에 이음매가 생긴다(실측 2026-09-07: 비비안 07-23 KRX 7,080 vs close 3,544 = 정확히 1/2).
    무결성 점검은 `scripts/audit-price-continuity.js`(|일간| > 30.5% 는 물리적으로 불가능).
  - 이 테이블은 v3.94 이후 **유일하게 올바른 과거 수급 출처**다. `screening_recommendations`의 `institution_buy_days`/`foreign_buy_days`는 방향 버그로 산출된 값이라 신뢰 금지.
- `disclosures`: DART 공시 메타데이터 (v3.98, 549,260건 / 2022-01~. 사전등록 유형 11종 분류.
  판정 기준은 `DISCLOSURE_VERDICT.md`. 본문은 저장하지 않는다 — `rcept_dt` 에 **접수 시각이 없어**
  장중/장후 구분이 불가능하고, 그것이 진입을 D+1 종가로 고정하는 근거다)
- `buyback_details`: 자기주식취득 결정 상세 (v3.98, 1,988건. 강제 흐름 축 판정 입력.
  판정 기준은 `BUYBACK_VERDICT.md` — **기각**됐다)
- `bonus_issue_signals`: 무상증자 실전 신호 + 성과 추적 (v3.98. 원수익과 **매칭초과**를 둘 다 남긴다 —
  후자만 백테스트와 비교 가능하다)
- `source_reconciliation`: KIS↔KRX 일별 대조 (v3.97)
- `success_patterns`: +10% 달성 종목 지표 특징
- ~~`recommendation_statistics` / `overall_performance` (뷰)~~ — 2026-08-25 제거(코드 사용처 0). 정의는 git history 참고.

### 저장 기준
- B등급(50점) 이상 전체 저장
- Golden Zones 감지 종목도 예외 저장

### 실시간 성과 조회
```
GET /api/recommendations/performance?days=30
```
- 추천가 대비 현재 수익률
- 등급별 승률/평균 수익률
- 연속 급등주 감지 (2일+ 연속 상승)

### 성공 패턴 분석 (`/api/patterns`)

**수집** (`POST`): `recommendation_daily_prices`에서 +10% 달성 종목을 탐색하여 `success_patterns` 테이블에 추천 시점 지표 특징 저장. 배치 쿼리로 최적화 (N+1 문제 해결).

**조회** (`GET`): 수집된 패턴 통계 분석 + 스코어링 임계값 튜닝 인사이트 생성.

인사이트 항목 (최대 18개):

| 카테고리 | 인사이트 | 분석 내용 |
|---------|---------|----------|
| 거래량 | 거래량 비율 | 성공 종목의 최적 거래량 배수 구간 |
| 거래량 | 비대칭 비율 | 매수세/매도세 비율과 성공 상관 |
| 거래량 | 거래량 가속도 | 가속 패턴 비율과 성공 상관 |
| 거래량 | VPD 원시값 | 거래량-가격 괴리 최적 구간 |
| 고래 | 고래 감지율 | 성공 종목 중 고래 감지 비율 |
| 고래 | 확인 vs 미확인 | +30점/+15점 차등의 실효성 검증 |
| 시세 | RSI | 과열 기준(85) 적정성 |
| 시세 | MFI | 강한유입 기준 적정성 |
| 시세 | 이격도 | 과열 기준(120) 적정성 |
| 시세 | 윗꼬리 비율 | 30% 페널티 기준 검증 |
| 시세 | 당일 등락률 | 최적 진입 등락률 구간 |
| 시세 | 탈출속도 | +5점 가점의 실효성 |
| 수급 | 기관 매수일 | 기관 연속매수와 성공 상관 |
| 수급 | 외국인 매수일 | 외국인 연속매수와 성공 상관 |
| 수급 | 쌍방수급 | 동시 매수 vs 단독 매수 성과 비교 |
| 종합 | 연속 상승일 | 최적 진입 타이밍 |
| 종합 | 시가총액 | 시총 구간별 성공률 |
| 종합 | 점수 구간별 수익률 | TOP3 우선순위 검증 |
| 종합 | 달성 소요일 | 추적 기간 적정성 |

---

## ⚙️ 환경변수

```
# 필수
KIS_APP_KEY=<한국투자증권 앱 키>
KIS_APP_SECRET=<한국투자증권 앱 시크릿>

# Supabase
SUPABASE_URL=<Supabase 프로젝트 URL>
SUPABASE_ANON_KEY=<Supabase Anon Key>

# 텔레그램
TELEGRAM_BOT_TOKEN=<텔레그램 봇 토큰>
TELEGRAM_CHAT_ID=<알림 받을 채팅 ID>   # 웹훅은 이 채팅에서 온 명령만 처리 (미설정 시 전부 거부)
TELEGRAM_WEBHOOK_SECRET=<setWebhook secret_token과 같은 값>   # 2026-11-02~. 설정 시 X-Telegram-Bot-Api-Secret-Token 헤더 검증
# ⚠️ 웹훅 URL 재등록 시 반드시 secret_token 을 같이 넘길 것 — 안 넘기면 모든 명령이 401로 거부된다.
#    값 보관: C:\Users\knoww\.secrets\investar-telegram-webhook-secret.txt

# cron 인증 (2026-11-02~) — 미설정 시 save/alert/track/night-futures/post-market·update-prices 전부 401
CRON_SECRET=<임의 64hex>   # Vercel cron은 이 변수가 있으면 Authorization: Bearer 를 자동으로 붙인다
# ⚠️ Cloudflare Worker(investar-cron, knowwhere86 계정)에도 같은 값을 wrangler secret 으로 넣어야 한다.
#    값 보관: C:Usersknoww.secretsinvestar-cron-secret.txt   검증 코드: backend/cronAuth.js
#    로컬 스크립트가 핸들러를 직접 부를 땐 req._internal = true (scripts/calc-expectations.js 참고)

# 선택 (Gist 패턴 저장)
GITHUB_GIST_ID=<GitHub Gist ID>
GITHUB_TOKEN=<GitHub Personal Token>
```

---

## 🛠️ 로컬 개발

```bash
npm install
npm start        # http://localhost:3001

# API 테스트
curl http://localhost:3001/api/screening/recommend?limit=5
curl http://localhost:3001/api/recommendations/performance?days=7
```

### 개발 원칙
- 파일 수정 시 Read + Edit 도구 우선 사용 (자동화 스크립트 실패 시 사용자에게 떠넘기지 말 것)
- KIS API chartData는 **내림차순** (chartData[0] = 최신, slice(0, N) = 최근 N개)
- Vercel 타임아웃 60초 제한 주의
- KIS API Rate Limit: 초당 20회 (200ms 간격)
- **저변동성 실시간 관측은 2026-09-07 종료.** 시작 근거였던 "표본 부족"이 2026-08-24~25
  641/1,133거래일 표본으로 해소됐고 판정도 그쪽으로 이관됐다("고르는 덴 못 쓰고 버리는 덴 유효").
  판정이 끝났는데 관측만 매 거래일 돌고 있었다(20일 기록, 읽는 코드 0곳).
  `record-lowvol-picks.yml`·`scripts/record-lowvol-picks.js`·`lowvol_observations` 제거.
  분석 스크립트 `scripts/lowvol-attribution.js` 는 판정 근거 재현용이므로 **남긴다**.
- **⚠️ Vercel 서버리스 함수 12개 한도(Hobby).** `api/**/*.js` 가 12가 되면 **배포가 실패한다** —
  GitHub Actions는 초록불이고 Vercel 단계에서만 실패해 눈치채기 어렵다(2026-09-07 실측: 11→12에서 실패).
  새 엔드포인트는 기존 핸들러에 쿼리로 얹거나(`?view=`, `?mode=`) `_접두` 모듈로 뺄 것.
  현재 9개. 2026-09-07 두 개를 제거했다:
    - `api/health.js` — 2025-10-24 초기 스캐폴딩 이후 11개월간 호출처 0. DB·외부 API 연결도
      확인하지 않고 `{status:'OK'}` 만 반환해 실질 기능이 없었다.
    - `api/patterns/volume-dna.js` — DNA 탭과 함께 삭제(3-3 절 참고).

---

## 🔁 자동 운영 진단 시스템 (v3.86, 2026-04-28)

매주 일요일 22:00 KST(13:00 UTC) GitHub Actions `render-operating-state`(→ `scripts/run-weekly-diagnostic.js`)가 3가지 진단을 자동 산출하여 `weekly_diagnostics` 테이블에 누적. 권장 timing이 현재 정책과 다르면 **즉시 `active_policy` 자동 갱신 (Phase 3)**.

### 3가지 주간 진단

1. **점수 모델 건강도**: 점수 구간(45-55/55-65/65-75/≥75) × active_policy timing 수익률의 Spearman r
   - `> 0.3` healthy / `-0.3 ~ 0.3` broken / `< -0.3` inverted
   - 측정 윈도우는 `active_policy`의 (buy_offset_day, sell_offset_day)를 따라감 (없으면 D+0→D+3 fallback)
2. **권장 매매 타이밍**: in-sample 8주 (k,n) 매트릭스 스캔. **v3.95: 판정 기준은 절대 부호가 아니라 현행 `active_policy` 대비 상대 우위**(`edge = 후보 − 현행`, 주별 `edge>0` 비율 = `beatRatio`) → `robust`(전 주 우세) / `majority`(≥70%) / `least_bad`. 후보 정렬은 `minEdge`(최저주 우위) 최대화.
3. **TOP1 알파**: 최근 30일 TOP1 vs TOP3 평균 알파, 현재 timing(D+0,D+3) vs 권장 timing 두 가지

### 진단 진단 (meta-monitor)

매주 진단 시 4주 전 진단이 권장한 (k,n)으로 후속 4주 가상 운영했다면 어땠을지 후향 계산.
`meta_alpha_vs_baseline` 누적이 양수이면 진단의 예측력 작동 중. 음수 누적 시 진단 자체 의심.

### 운영 정책 (active_policy)

`active_policy` 단일 행 테이블 (default `D+0매수, D+3매도`). 변경 트리거로 `active_policy_history` 자동 기록.

**자동 변경은 quality 게이트를 통과할 때만** (`set_by='auto-diagnostic'`). 권장 timing ≠ active_policy라도 무조건 갱신하지 않는다:

| quality (v3.95: **현행 대비** 기준) | 자동 적용 |
|---|---|
| `robust` — 전 주에서 현행보다 나음 | 즉시 |
| `majority` — ≥70% 주에서 현행보다 나음 | **2주 연속 동일 권고**일 때만 |
| `least_bad` — 그 외 | 권고만, 적용 안 함 |

수동 설정도 위 조건 충족 시 자동이 덮어쓴다. 수동 변경 방법:
- 텔레그램: `/policy D+1 D+10 [사유]`
- Supabase 대시보드 직접 update

> **⚠️ v3.95 이전: 이 게이트는 하락장에서 구조적으로 잠겨 있었다.** 기준이 "주별 수익>0 비율"이라
> 하락 레짐에선 어떤 조합도 70%를 넘길 수 없어 항상 `least_bad` → **2026-05-05 이후 3개월간
> 자동 변경 0회**. 보유기간 단축이 가장 필요한 국면에 게이트가 닫히는 구조였다. 상대 기준으로
> 바꾼 뒤 과거 재현: 상승장(5/11·6/1)은 `beat=0%`로 **변경 없음**(휩쏘 없음), 하락장은 2주 연속
> 확인 후 열림. 현행 정책 자신은 edge가 0이라 통과 못 하므로 "현행이 최선이면 안 바뀜"이 성립.

### 텔레그램 메시지

- **일일 ALERT/SAVE 끝 한 줄**: `📊 주간진단(M/D): 권장 D+2매수→D+10매도 | 점수건강 양호 | TOP1알파 +9.8%p ⚠️ 적용중 D+0→D+3 (1주 차이)`
- **일요일 풀 진단** (cron 직후): 5개 섹션 (권장 매매 타이밍 / 점수 모델 건강도 / TOP1 알파 / 진단 신뢰도 / 운영 정책 비교 / 검토 권고)

### 텔레그램 명령어 추가
- `/진단` — 주간 진단 즉시 실행 (재실행 시 같은 주는 upsert)
- `/policy show` — 현재 매매 정책 + 최신 진단 비교 조회
- `/policy D+1 D+10 [사유]` — 정책 수동 변경 (또는 `/policy 1 10 사유`)

### 자동 생성 파일 (Vercel runtime에서는 skip)
- `OPERATING_STATE.md` (덮어쓰기): 현재 운영 파라미터 단일 페이지
- `WEEKLY_DIAGNOSTICS.md` (append): 주간 진단 시계열 이력

### 프론트엔드 추가

- **추천 카드**: 매수 D+N(MM/DD) 종가 / 매도 D+N(MM/DD) 종가 표시 (active_policy 기준, 평일 N일 후)
- **TOP3 헤더**: 현재 매매 정책 박스 + 진단 권장과 차이 시 노란 경고
- **신규 탭 "📊 운영 진단"**:
  - 현재 정책 카드
  - 차이 알림 (진단 권장 ≠ active_policy)
  - 주간 진단 이력 테이블 (12주, 권장 timing/점수건강/TOP1알파/meta알파/정책일치)
  - 정책 변경 이력 테이블 (active_policy_history)
- **성과 검증 탭 토글**: TOP3 카드에 진입 시점 토글 `D+0 / D+1 / 정책 D+N` — 통계 카드(승률/평균수익/최대수익) 즉시 재계산. `daily_prices.cumulative_return` 기반 클라이언트 환산.

### 데이터베이스 추가

- `weekly_diagnostics`: 주간 진단 누적 (47개 컬럼 — 4 진단 + active 비교 4 + meta 7 + warnings 등)
- `active_policy`: 단일 행 매매 정책 (수동 update only)
- `active_policy_history`: 정책 변경 이력 (trigger 자동 기록)

SQL 파일: `supabase-weekly-diagnostics.sql`, `supabase-active-policy.sql`, `supabase-policy-diff.sql`, `supabase-meta-monitor.sql`

### Cron 스케줄

| 시각 (KST) | 모드 | 비고 |
|----------|------|------|
| 일 22:00 | GitHub Actions `render-operating-state` | 진단 INSERT + 풀 메시지 발송 + 문서 렌더 |

> **⚠️ 2026-10-06: Vercel cron에서 이전.** `?mode=weekly-diagnostic`이 60초 한도를 넘어
> 2026-08-30부터 매주 `FUNCTION_INVOCATION_TIMEOUT` → 6주간 `weekly_diagnostics` 공백.
> 문서 렌더는 따로 돌아 "멈춘 진단"이 정상처럼 보였다. 이제 진단이 실패하면 워크플로가 빨간불이 된다.
> 텔레그램 `/진단` 명령은 여전히 Vercel 경로라 타임아웃될 수 있다. 누락 주는 백필하지 않았다
> (`--asOf` 백필이 active_policy 자동적용을 건드릴 수 있어서).

(alert/save는 Cloudflare Workers로 이관. 12함수 한도 회피 위해 `save-daily-recommendations.js`에 mode 통합.)

---

## 🔮 To-Do 검토 리스트

데이터 축적 후 검증이 필요한 개선 후보. 섣불리 적용하지 말고 데이터 기반으로 판단할 것.

### 1. TOP3 기관매수 필터 강화 (대기: 25건+ 데이터 필요)

- **내용**: TOP3 선별 시 `기관매수일 ≥ 1일` 필터 추가
- **근거**: TOP1 분석(2026-02-23, 14건)에서 기관≥1일 필터 적용 시 승률 100% (8/8)
- **리스크**: 샘플 14건으로 통계적 신뢰도 부족. 필터 추가 시 TOP3가 없는 날 발생 가능
- **검증 방법**: `scripts/analyze-top1-performance.js` 재실행 → 25건+ 데이터에서 기관≥1일 승률 90%+ 유지 시 적용
- **적용 범위**: TOP3 선별(`selectTop3`, `selectSaveTop3`, `selectAlertTop3`)에만 적용, 전체 스코어링은 변경 없음

### 2. 업종별 베타 반영 (보류)

- **내용**: 업종 지수 대비 종목 민감도(베타)를 스크리닝/TOP3에 활용
- **보류 사유**: API 호출 +20~40개 증가, Vercel 60초 타임아웃 리스크, 단기(1-3일) 전략에서 베타 유효성 미검증
- **대안**: v3.69에서 업종 전망 뱃지(sector_outlook_stats) 구현 완료. 업종 분산은 뱃지 기반으로 사용자가 판단.
- **검증 결과**: 같은 업종 TOP3 동시 선정 시 대안 없어 전부 하락한 사례 확인 (2026-03-03). 다른 업종 대안 있을 때 TOP1 하락→대안 상승 55%.
- **v3.89 업데이트 (2026-05-31 성과 진단)**: TOP3 손익의 67~69%가 전기·전자(반도체) 편중, 비반도체는 3개월 내내 매달 손실(중앙 -1~-2%/승률 30~35%) → **단일 구조적 리스크 = 반도체 편중**. 단, v3.82 leading_score 매핑 버그로 반도체 등 68%가 leading_score=0 처리돼 주도업종 뱃지가 무력했음을 발견·수정(매핑 32%→98%). `⚠️ 부진업종` 경고 뱃지 추가(leading_score<-0.5). **섹터 게이트(자동 제외)는 보류** — leading_score(1~3일 초과수익)는 임계값 0("뒤처진 섹터 회피")만 약하게 유효, 1.0+ 조이면 추격매수로 역전. 느린 추세(20~60일) 신호 재검토는 다른 레짐 데이터 확보 후. 평가는 active_policy 지평(D+1→D+10)으로 — D+3 평가 금지.

### 3. 오늘의 동향 로직 진단 결합 (진행 예정)

> ⚠️ **2026-07-17 확인**: 아래가 참조하는 `check-today.js`는 리포에도 로컬에도 없음.
> `.gitignore`의 `check-*.js` 패턴에 걸려 커밋된 적이 없고 유실된 것으로 보임.
> 다만 `performance.js:492~568`에 `diagnosis`(당일 동향 진단)가 이미 구현돼 응답에 실려
> 나가고 있으므로, 이 항목은 "유실된 파일 복원"이 아니라 **기존 `diagnosis` 로직을
> 텔레그램 결산 메시지로 확장**하는 것으로 재정의해야 함.

- **내용**: `check-today.js`의 당일 동향 분석 로직을 텔레그램 결산(`save`) 메시지 코멘트 및 웹 프론트엔드 통찰력 배지로 통합
- **세부 작업**:
  1. **수급 데이터 조건 반영**: 외인/기관 순매수 수급을 진단 로직(if문)에 포함 (예: 주가 하락에도 메이저 수급 유입 시 긍정적 해석 추가)
  2. **상승/횡보 시그널 추가**: 하락 외에 상승 시그널(+3% 초과 등) 발생 시 거래량 동반 여부에 따른 강한 추세 형성 판단 로직 보강
  3. **비교 기준선 다각화**: 전일 단일 거래량 비교의 노이즈를 줄이기 위해 '최근 5일 평균 거래량' 등을 비교 기준에 추가하여 안정화
  4. **모듈화 및 파이프라인 연동**: 해당 로직을 모듈형태로 분리하여 `api/cron/save-daily-recommendations.js`의 TOP3 매핑 단계에서 코멘트(🛡️,⚠️,📊)로 산출되도록 연동
- **기대 효과**: 추천 종목의 당일 종가 변동에 대한 실질적인 매매/홀딩 판단 기준(A/S)을 제공하여 투자 심리 안정 및 분석 신뢰도 대폭 향상

### 4. TOP1/2/3 정렬 로직 재최적화 (대기: 2026-06-15 이후)

- **내용**: v387 정렬(수급등급→기관매수일→스윗스팟)이 실제 성과와 불일치 가능성 확인
- **근거**: 2026-05-25 분석(n=13)에서 TOP3 성과가 TOP1보다 D+1/D+5/D+10 모두 우월. TOP2가 전 구간 최하위.
- **리스크**: 표본 13건으로 통계적 신뢰도 부족. 역선택일 수도 있고 우연일 수도 있음.
- **검증 방법**: `scripts/sort-optimizer.js` 재실행 → 순위별(TOP1/2/3) D+1, D+3, D+10 성과를 504개 정렬 조합으로 전수 탐색. TOP1 D+10 승률 60%+ 조합이 현 v387보다 우위일 때 교체.
- **검증 시점**: D+10 데이터 30건+ 확보 예상 시점 (2026-06-15 이후)

### 5. score_health broken 시 수급 중심 필터 전환 (대기: 검증 필요)

- **내용**: 주간 진단 `score_health_label = 'broken'` 상태에서 TOP3 선별 기준을 점수 중심 → 순수 수급(기관≥2일 OR 외인≥2일 OR 확인된 고래) 중심으로 전환
- **근거**: 2026-05-11, 05-18 2주 연속 broken 상태에서 점수 높은 종목(A~S등급)이 B등급보다 실제로 더 좋지 않은 사례 다수
- **리스크**: broken 상태가 일시적(2~3주)이라면 과적응. 수급 중심 전환 시 TOP3가 없는 날 발생 가능.
- **검증 방법**: broken 구간(05/11~) TOP3의 등급별 실제 D+3 수익을 정상 구간과 비교. broken 시 B등급 수익 > A등급 수익이 통계적으로 유의하면 적용.
- **검증 시점**: broken 구간 추천 종목 D+3 데이터 15건+ 확보 후 (2026-06-01 이후)

### 6-A. 깔때기 뒤집기 검증 — 풀 밖 수급-우선 신호 (v3.94 설계 개정)

- **내용**: `market_flow_daily`(전 종목 일별 수급+가격)에서 "순위에 뜨기 전" 매집 신호(기관/외인 연속 순매수 + 거래량 점증 + 가격 횡보)를 형성해, **풀 밖 수급 신호 vs 매칭 대조군 vs 현행 TOP3 vs KOSPI**를 비교.
- **배경(2026-07-06 구조 진단)**: 현행 풀(거래량 순위 top30)은 주목 정점 이후 표본이라 음의 드리프트(4~6월 풀 전체 -2.0%/승30%), 건당 알파 전 기간 -6~-7.5%p. 철학("조용한 매집 선점")과 표본추출("가장 시끄러운 30개")의 모순이 근본 원인 가설.

> #### ⚠️ v3.94 설계 개정 (2026-07-17) — 원안은 실행 불가였다
>
> **(1) 시점 근거가 틀렸다.** 원안은 "백필(5월 말~) + 신규 2주면 확보"였으나, 실측 결과
> `market_flow_daily`의 전 종목 수집 구간은 **2026-05-22~07-16의 38거래일뿐**이다.
> 신호일 수 = 전체 − L(신호형성 깊이) − H(평가지평):
>
> | 설계 | 신호일 | 신호종목 | 일평균 | **독립블록** |
> |---|---|---|---|---|
> | 원안 (L=20, streak=5) | 8 | 146 | 18.3 | **0.8** |
> | 완화 (L=10, streak=3) | 18 | 1,298 | 72.1 | **1.8** |
> | 최대완화 (L=5, streak=2) | 23 | 10,354 | 450.2 | **2.3** |
>
> **핵심: 필터를 완화해 표본을 70배 늘려도 독립블록은 0.8→2.3에 그친다.** 제약은 필터가
> 아니라 달력이다. D+10 윈도우가 겹치므로 겹친 코호트는 **같은 10일 시장 구간을 반복 측정**할
> 뿐이다. 블록<2면 "폭락장 10일 1회"를 본 것이고, 어떤 수치가 나와도 결론이 아니다.
> (독립블록 = 신호일 ÷ H)
>
> **(2) 절대수익 비교는 베타에 잡아먹힌다.** 원안의 "vs KOSPI"만으로는 부족하다. 신호가
> 소형주에 쏠리면 폭락장에선 신호 탓이 아니라 사이즈 탓으로 나빠 보이고, 소형주 랠리엔
> 반대가 된다. v3.90~3.92 시총 플로어 saga가 이미 밟은 함정이다.
>
> **(3) 비교 단위가 불공정하다.** "신호 종목 전체 평균(일 72~450개)" vs "TOP3(3개)"는
> 광범위 스크린과 상위 3개 선별의 비교다. TOP3와 견주려면 신호 집합도 **랭킹해서 상위 3개**로 좁혀야 한다.
>
> #### 개정 설계
>
> - **주 지표 = 동일일·동일 시총분위 매칭 초과수익.** 같은 날 같은 시총 5분위의 비신호 종목
>   평균 대비 초과. 시장·사이즈 요인을 제거해야 "수급 신호 자체"의 알파가 보인다.
>   보조로 vs KOSPI(`overnight_predictions.kospi_close` 시계열 — `kospi_close_change` 신뢰 금지), vs 현행 TOP3.
> - **신호 형성 깊이 L=10** 주력(신호일 18일), L=20은 강건성 확인용.
> - **평가 지평 H=D+10 유지**(active_policy 지평, D+3 평가 금지 원칙). D+1/D+3/D+5 병기해 지평 민감도만 관측.
> - **TOP3 대응 비교**: 신호 집합을 수급강도 → 거래량 점증률 순으로 랭킹해 **일별 상위 3개**를 뽑아 현행 TOP3와 동수 비교.
> - **판정 시점을 분리한다.** (`blocks = (N − L − H) / H` → 블록 b 확보에 필요한 거래일 `N = L + H×(b+1)`)
>
>   | 독립블록 | L=10 필요N / 부족 | 달성 | L=20 필요N / 부족 | 달성 |
>   |---|---|---|---|---|
>   | 2 | 40d / +2d | 2026-07-21 | 50d / +12d | 2026-08-04 |
>   | **3 (판정 최소)** | **50d / +12d** | **2026-08-04** | 60d / +22d | 2026-08-19 |
>   | 4 | 60d / +22d | 2026-08-19 | 70d / +32d | 2026-09-02 |
>   | 6 | 80d / +42d | 2026-09-16 | 90d / +52d | 2026-10-06 |
>
>   - **2026-07-20 = 중간 관측**. 방향성과 파이프라인 검증만. **기각·채택 모두 금지**(블록 1.8).
>   - **정식 판정 = 2026-08-04**(L=10, 블록 3). L=20 강건성 확인은 08-19.
>   - 스크립트가 블록 3 미만이면 자동으로 "중간 관측"으로 출력하고 판정을 거부한다.
> - **판정 기준**: 매칭 초과수익이 블록별로 일관되게 양수 → 깔때기 전환 설계. 일관되게 음수 또는 무차별 → 가설 기각, 시스템을 베타+리스크컨트롤 수단으로 재규정.
> - **주의**: 이 검증의 수급은 반드시 `market_flow_daily`에서 **올바른 방향**(그날부터 과거로)으로 재계산할 것. `screening_recommendations`의 수급 컬럼은 v3.94 이전 방향 버그 산출값이라 사용 금지. 참고 구현: `scripts/revalidate-supply-sort.js`.

### 6-B. 선행 지표 모듈 — **2026-09-07 삭제로 종결**

재개 조건(#6-A 알파 확인)이 2026-08-24 깔때기 기각 확정으로 불성립. 실사용 0회.
`smartPatternMining` / `volumeDnaExtractor` / `api/patterns/volume-dna` / 프론트 DNA 탭 전부 제거.
되살릴 일이 생기면 git history 참고. 시간축(내림차순)부터 바로잡을 것.


### 6. D+1 급락 종목 즉시 손절 경고 (구현 가능, 효과 검증 필요)

- **내용**: 추천 후 D+1에 -10% 이하 종목 발생 시 트래킹 메시지에 🚨 즉시 손절 권고 추가
- **근거**: 04/27 디바이스 D+1 -46.2% 사례. 현재는 D+1 손절 경고가 -5% 기준이나 추천 종목에 한해 더 빠른 대응 필요.
- **리스크**: 일시적 낙폭 후 반등 사례가 많으면 오히려 손해. D+1 -10% 이후 실제 최종 손실 vs 반등 비율 확인 필요.
- **검증 방법**: 현재 데이터에서 D+1 -10% 이하 사례의 D+3, D+5 수익 분포 확인. D+3에서도 손실 지속 비율 70%+ 시 구현.
- **검증 시점**: 즉시 확인 가능 (표본 수 부족하더라도 방향성 확인)

---

**Platform**: Windows (C:\Users\knoww\investar)
**공식**: Base(0-25) + Whale(0/15/30) + Momentum(0-30) + Trend(0-15) + SignalAdj = Total(0-100)

> 변경 이력은 [CHANGELOG.md](./CHANGELOG.md) 또는 `git log` 참고.
