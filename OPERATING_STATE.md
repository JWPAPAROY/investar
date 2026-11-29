# Investar 운영 상태 (자동 생성)

> ⚠️ 이 파일은 **DB(weekly_diagnostics / active_policy)에서 통째로 렌더**됩니다.
> 수동 편집하지 마세요 — 다음 렌더에서 덮어쓰입니다.
> 갱신 주체: `.github/workflows/render-operating-state.yml` (일요일 진단 cron 이후) 또는
> 로컬 `node scripts/render-operating-state.js`.
> ※ Vercel cron은 read-only FS라 이 파일을 쓰지 못합니다. 그래서 갱신을 CI로 분리했습니다.

**최종 렌더**: 2026-11-30 06:04 KST
**최신 진단 주**: 2026-11-23 (asOf 기준 주의 시작일)

---

## 🔴 실제 적용 중인 매매 정책 (active_policy)

| 항목 | 값 |
|------|-----|
| **적용 중** | D+3 종가 매수 → D+7 종가 매도 |
| **적용 시작** | 2026-11-29 |
| **설정 주체** | auto-diagnostic |
| **사유** | 주간진단(2026-11-23) 자동적용: D+3→D+7 (quality=majority, in-sample avg -4.14%, 2주 연속 권고) |


## 최신 진단 권장값

| 항목 | 값 |
|------|-----|
| **권장 매수일** | D+3 종가 |
| **권장 매도일** | D+7 종가 |
| **점수 모델 건강도** | ⛔ 역전 (ρ=-1.00, 밴드 5개) |
| **건강도 판정축** | 단조축(점수 높을수록 좋은가) |
| **TOP1 알파 (적용 중 timing)** | +3.01%p |
| **TOP1 알파 (권장 timing)** | +3.42%p |

## 진단 표본

- **권장 timing in-sample 평균**: -4.14%
- **권장 timing 최저주**: -9.77%
- **OOS 검증 수익**: -3.59% (n=9)
- **in-sample 기간**: 8주 / 표본 81건
- **평가 대상 추천 수**: 1790

## 진단 신뢰도 (meta-monitor)

- **4주 전 권장**: D+3 → D+8
- **가상 운영 평균**: -4.52% (n=38, 승률 29%)
- **baseline 대비 알파**: +2.50%p ✅ 진단 효과 확인

## ⚠️ 경고

- optimal timing quality=majority (현행 대비 우세 주 비율 75% (edge 평균 1.17%p, 최저주 -2.05%p)) — 2주 연속 동일 권고로 **자동적용됨** (D+3→D+7, in-sample avg -4.14%, 최저주 -9.77%)
- ⚠️ 자동적용된 조합의 in-sample 평균이 음수(-4.14%) — 상대 게이트(v3.95)는 현행 대비 우열만 본다
---

## Phase 3 (자동 적용) 이력

- **규칙**: quality=robust면 즉시, majority면 **2주 연속 동일 권고**일 때 `active_policy` 자동 갱신.
  v3.95부터 판정은 절대 부호가 아니라 **현행 정책 대비 상대 우열**이라, 하락 레짐에서는
  "덜 잃는 쪽"으로도 게이트가 열린다(채택안의 in-sample 평균이 음수일 수 있음).
- **주간 상세**: [WEEKLY_DIAGNOSTICS.md](./WEEKLY_DIAGNOSTICS.md)

| 변경 시각(KST) | 이전 | 이후 | 주체 | 사유 |
|---|---|---|---|---|
| 2026-11-30 06:04 | D+3→D+8 | D+3→D+7 | auto-diagnostic | 주간진단(2026-11-23) 자동적용: D+3→D+7 (quality=majority, in-sample avg -4.14%, 2주 연속 권고) |
| 2026-10-26 01:56 | D+2→D+10 | D+3→D+8 | auto-diagnostic | 주간진단(2026-10-19) 자동적용: D+3→D+8 (quality=majority, in-sample avg -1.84%, 2주 연속 권고) |
| 2026-08-23 22:42 | D+1→D+10 | D+2→D+10 | auto-diagnostic | 주간진단(2026-08-17) 자동적용 (quality=majority, 2주 연속, in-sample avg -4.63%, min -30.70%) |
| 2026-08-23 22:42 | D+1→D+10 | D+2→D+10 | auto-diagnostic | 주간진단(2026-08-17) 자동적용: D+2→D+10 (quality=majority, in-sample avg -4.63%, 2주 연속 권고) |
| 2026-05-05 11:54 | D+2→D+10 | D+1→D+10 | manual | v376복귀+D+1매수확인: 동일데이터 역대전략비교에서 v376 D+1→D+10 +11.48% 최고. D+1기준 최적 보유기간 스캔에서 D+10이 정점 확인. |
| 2026-04-30 19:24 | D+0→D+3 | D+2→D+10 | auto-diagnostic | 주간진단(2026-04-27) 자동적용 (in-sample avg 6.03%, min 1.01%) |
