/*
  Rental voucher split — legacy two-section voucher check (READ-ONLY, SELECT only).
  Run on UAT and PROD in SSMS against the FleetOps database. Changes nothing.

  After go-live, a new Close voucher for a car looks for that car's newest rental
  voucher whose close part is NOT done. Old combined (two-section) vouchers count:
    - open part NOT signed  -> the first Close for that car is REFUSED
                               ("Open voucher VF-... isn't signed yet").
    - open part signed      -> the first Close LINKS to it and marks it
                               "Closed on VF-..." (right if it is the current hire,
                               wrong if it is an old, abandoned voucher).
  "Close part done" = close-hirer signed OR close lock OR close.closedOn set
  (same rule the app uses).
*/
SET NOCOUNT ON;

IF OBJECT_ID('tempdb..#legacy') IS NOT NULL DROP TABLE #legacy;

SELECT
  v.id,
  'VF-' + RIGHT('000000' + CAST(v.id AS varchar(10)), 6)          AS voucher_no,
  v.voucher_type,
  v.status,
  v.job_id,
  v.vehicle_number,
  UPPER(REPLACE(REPLACE(ISNULL(v.vehicle_number, ''), ' ', ''), '-', '')) AS plate,
  v.created_at,
  DATEDIFF(day, v.created_at, GETDATE())                          AS age_days,
  CASE WHEN v.signatures LIKE '%"slotKey":"open-hirer"%'
         OR (ISJSON(v.section_locks) = 1 AND JSON_VALUE(v.section_locks, '$.open') IS NOT NULL)
       THEN 1 ELSE 0 END                                          AS open_signed,
  CASE WHEN v.signatures LIKE '%"slotKey":"close-hirer"%'
         OR (ISJSON(v.section_locks) = 1 AND JSON_VALUE(v.section_locks, '$.close') IS NOT NULL)
         OR (ISJSON(v.form_data) = 1
             AND NULLIF(LTRIM(RTRIM(JSON_VALUE(v.form_data, '$."close.closedOn"'))), '') IS NOT NULL)
       THEN 1 ELSE 0 END                                          AS close_done
INTO #legacy
FROM fc_vehicle_voucher_forms v
WHERE v.voucher_type IN ('rental-st-passenger', 'rental-st-commercial',
                         'rental-lt-passenger', 'rental-lt-commercial')
  AND v.status IN ('DRAFT', 'SIGNED');

/* The one a car's first new Close would hit: newest not-closed per plate. */
IF OBJECT_ID('tempdb..#hit') IS NOT NULL DROP TABLE #hit;
SELECT *
INTO #hit
FROM (
  SELECT l.*, ROW_NUMBER() OVER (PARTITION BY l.plate ORDER BY l.id DESC) AS rn
  FROM #legacy l
  WHERE l.close_done = 0 AND l.plate <> ''
) x
WHERE x.rn = 1;

/* 1) Totals */
SELECT
  (SELECT COUNT(*) FROM #legacy)                         AS legacy_rental_vouchers,
  (SELECT COUNT(*) FROM #legacy WHERE close_done = 0)    AS close_not_done,
  (SELECT COUNT(*) FROM #hit)                            AS cars_affected,
  (SELECT COUNT(*) FROM #hit WHERE open_signed = 0)      AS cars_close_would_be_REFUSED,
  (SELECT COUNT(*) FROM #hit WHERE open_signed = 1)      AS cars_close_would_LINK;

/* 2) Affected cars by age of the voucher they would hit */
SELECT
  CASE WHEN age_days <= 30  THEN '1: 0-30 days'
       WHEN age_days <= 90  THEN '2: 31-90 days'
       WHEN age_days <= 180 THEN '3: 91-180 days'
       ELSE                      '4: over 180 days' END  AS age_band,
  SUM(CASE WHEN open_signed = 0 THEN 1 ELSE 0 END)        AS would_be_refused,
  SUM(CASE WHEN open_signed = 1 THEN 1 ELSE 0 END)        AS would_link,
  COUNT(*)                                                AS cars
FROM #hit
GROUP BY CASE WHEN age_days <= 30  THEN '1: 0-30 days'
              WHEN age_days <= 90  THEN '2: 31-90 days'
              WHEN age_days <= 180 THEN '3: 91-180 days'
              ELSE                      '4: over 180 days' END
ORDER BY age_band;

/* 3) Per car: the voucher a first new Close would hit, oldest first */
SELECT
  h.plate,
  h.voucher_no,
  h.voucher_type,
  h.status,
  CASE WHEN h.open_signed = 1 THEN 'would LINK' ELSE 'would be REFUSED' END AS effect,
  h.created_at,
  h.age_days,
  h.job_id,
  (SELECT COUNT(*) FROM #legacy o
    WHERE o.plate = h.plate AND o.close_done = 0 AND o.id < h.id)            AS older_not_closed_behind_it
FROM #hit h
ORDER BY h.age_days DESC, h.plate;

DROP TABLE #hit;
DROP TABLE #legacy;
