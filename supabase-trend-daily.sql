-- 구글 트렌드 일별 인기 검색어 (2026-12-04) — scripts/collect-trend-daily.js, 워크플로 trend-daily.yml
--
-- 왜 지금부터 쌓나: 위키·네이버·구글 검색량 추이·Polymarket 은 나중에 과거분을 다시 받을 수 있지만,
--   구글 '일별 인기 검색어'는 그날 받지 않으면 사라진다. 테마 레이더(새로 뜨는 단어 발견)의 원자료.
-- 쓰기는 insert 만 허용한다(기존 macro 테이블처럼 FOR ALL 을 열지 않는다 — anon 키로 고치거나 지울 수 없게).
CREATE TABLE IF NOT EXISTS trend_daily (
  geo          TEXT        NOT NULL,          -- 'US' | 'KR'
  query        TEXT        NOT NULL,          -- 인기 검색어 원문
  pub_at       TIMESTAMPTZ NOT NULL,          -- RSS pubDate (구글이 그 검색어를 올린 시각)
  traffic      TEXT,                          -- '100+', '2K+', '1M+' 원문
  traffic_min  INTEGER,                       -- traffic 의 하한 숫자
  news         JSONB,                         -- [{title, source, url}] 최대 3건
  fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (geo, query, pub_at)
);
CREATE INDEX IF NOT EXISTS trend_daily_pub ON trend_daily (pub_at DESC);

ALTER TABLE trend_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "trend_read"   ON trend_daily;
DROP POLICY IF EXISTS "trend_insert" ON trend_daily;
CREATE POLICY "trend_read"   ON trend_daily FOR SELECT USING (true);
CREATE POLICY "trend_insert" ON trend_daily FOR INSERT WITH CHECK (true);
