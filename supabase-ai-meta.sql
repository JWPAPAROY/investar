-- 2026-12-06: 시가 전망 AI 해석 시도 기록 — 성공 모델·모델별 실패 코드(429 한도 초과 / 404 퇴역 / 503 과부하)
-- backend/overnightPredictor.js 의 lastAiMeta. 컬럼이 없어도 예측 저장은 이 필드만 빼고 된다(writeWithAiMeta).
alter table overnight_predictions add column if not exists ai_meta jsonb;
