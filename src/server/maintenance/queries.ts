/** Unknown servicing types must remain unconfigured; never borrow non-routine thresholds.
 * Ambiguous source identifiers are excluded across the full vehicle master, even on filtered reads.
 * SQL dates are projected as calendar strings: the DB uses Singapore wall time. */
export const selectMaintenance = `
DECLARE @selected TABLE(id nvarchar(100) PRIMARY KEY, vehicleNumber nvarchar(50), model nvarchar(255), cceOwner nvarchar(255), externalId nvarchar(100));
INSERT INTO @selected SELECT id,vehicle_number,model,cce_owner,external_id FROM vehicles
WHERE (@vehicleId IS NULL OR id=@vehicleId)
 AND (@q='' OR CHARINDEX(@q,vehicle_number)>0 OR CHARINDEX(@q,model)>0 OR CHARINDEX(@q,COALESCE(cce_owner,''))>0);
-- Legacy fleet servicing is an independent snapshot. Require a unique normalized
-- registration in BOTH complete masters, even when the dashboard is filtered.
DECLARE @legacy TABLE(vehicleId nvarchar(100), intervalMonths int, intervalKm int,
 lastDate date, lastKm int, nextDate date, nextKm int);
INSERT INTO @legacy
SELECT v.id,
 CASE WHEN parsed.intervalMonths BETWEEN 1 AND 120 THEN parsed.intervalMonths END,
 CASE WHEN parsed.intervalKm BETWEEN 1 AND 9999999 THEN parsed.intervalKm END,
 CASE WHEN parsed.lastDate<=CONVERT(date,@today,23)
  AND CONVERT(varchar(10),parsed.lastDate,23)=LTRIM(RTRIM(f.last_servicing_date)) THEN parsed.lastDate END,
 CASE WHEN parsed.lastKm BETWEEN 0 AND 9999999 THEN parsed.lastKm END,
 CASE WHEN CONVERT(varchar(10),parsed.nextDate,23)=LTRIM(RTRIM(f.next_servicing_date)) THEN parsed.nextDate END,
 CASE WHEN parsed.nextKm BETWEEN 0 AND 9999999 THEN parsed.nextKm END
FROM @selected v JOIN fc_fleet_listing f
 ON UPPER(LTRIM(RTRIM(f.vehicle_no)))=UPPER(LTRIM(RTRIM(v.vehicleNumber)))
CROSS APPLY (SELECT
 CASE WHEN NULLIF(REPLACE(LTRIM(RTRIM(f.servicing_interval_months)),',',''),'') NOT LIKE '%[^0-9]%' THEN TRY_CONVERT(int,NULLIF(REPLACE(LTRIM(RTRIM(f.servicing_interval_months)),',',''),'')) END intervalMonths,
 CASE WHEN NULLIF(REPLACE(LTRIM(RTRIM(f.servicing_interval_km)),',',''),'') NOT LIKE '%[^0-9]%' THEN TRY_CONVERT(int,NULLIF(REPLACE(LTRIM(RTRIM(f.servicing_interval_km)),',',''),'')) END intervalKm,
 TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(f.last_servicing_date)),''),23) lastDate,
 CASE WHEN NULLIF(REPLACE(LTRIM(RTRIM(f.last_servicing_mileage)),',',''),'') NOT LIKE '%[^0-9]%' THEN TRY_CONVERT(int,NULLIF(REPLACE(LTRIM(RTRIM(f.last_servicing_mileage)),',',''),'')) END lastKm,
 TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(f.next_servicing_date)),''),23) nextDate,
 CASE WHEN NULLIF(REPLACE(LTRIM(RTRIM(f.next_servicing_mileage)),',',''),'') NOT LIKE '%[^0-9]%' THEN TRY_CONVERT(int,NULLIF(REPLACE(LTRIM(RTRIM(f.next_servicing_mileage)),',',''),'')) END nextKm
) parsed
WHERE NULLIF(LTRIM(RTRIM(f.vehicle_no)),'') IS NOT NULL
 AND (SELECT COUNT(*) FROM fc_fleet_listing other
 WHERE UPPER(LTRIM(RTRIM(other.vehicle_no)))=UPPER(LTRIM(RTRIM(f.vehicle_no))))=1
 AND (SELECT COUNT(*) FROM vehicles other
 WHERE UPPER(LTRIM(RTRIM(other.vehicle_number)))=UPPER(LTRIM(RTRIM(v.vehicleNumber))))=1;
SELECT id,vehicleNumber,model,cceOwner FROM @selected ORDER BY vehicleNumber,id;
SELECT p.vehicle_id vehicleId,p.category,p.revision,p.plan_json planJson FROM fc_maintenance_plans p JOIN @selected v ON v.id=p.vehicle_id;
SELECT v.id vehicleId,s.interval_months intervalMonths,s.interval_km intervalKm,
 CONVERT(varchar(10),s.last_service_date,23) lastDate,s.last_service_km lastKm,
 CONVERT(varchar(10),s.next_service_date,23) nextDate,s.next_service_km nextKm,'Imported servicing' source
FROM @selected v CROSS APPLY (SELECT TOP (1) * FROM vehicle_servicing s WHERE s.vehicle_id=v.id
 AND UPPER(LTRIM(RTRIM(s.servicing_type))) IN ('SERVICING','ROUTINE SERVICING','ROUTINE_SERVICING')
 ORDER BY s.updated_at DESC,s.id DESC) s
UNION ALL
SELECT legacy.vehicleId,legacy.intervalMonths,legacy.intervalKm,
 CONVERT(varchar(10),legacy.lastDate,23),legacy.lastKm,
 CONVERT(varchar(10),legacy.nextDate,23),legacy.nextKm,'Imported fleet servicing'
FROM @legacy legacy WHERE NOT EXISTS (
 SELECT 1 FROM vehicle_servicing typed WHERE typed.vehicle_id=legacy.vehicleId
 AND UPPER(LTRIM(RTRIM(typed.servicing_type))) IN ('SERVICING','ROUTINE SERVICING','ROUTINE_SERVICING')
);
SELECT readings.vehicleId,readings.km,CONVERT(varchar(10),readings.readingDate,23) date,readings.source
FROM (
 SELECT v.id vehicleId,r.km,r.reading_date readingDate,r.source FROM @selected v JOIN fc_maintenance_readings r ON r.vehicle_id=v.id
 UNION ALL
 SELECT v.id,r.mileage_reading,r.created_at,'Rental movement' FROM @selected v JOIN rental_events r
 ON r.asset_id=v.id OR r.asset_id=v.vehicleNumber OR (v.externalId IS NOT NULL AND r.asset_id=v.externalId)
 WHERE NOT EXISTS (
  SELECT 1 FROM vehicles other WHERE other.id<>v.id
   AND (r.asset_id=other.id OR r.asset_id=other.vehicle_number
    OR (other.external_id IS NOT NULL AND r.asset_id=other.external_id))
 )
 UNION ALL
 SELECT v.id,i.mileage_reading,i.inspection_date,'Finalized inspection' FROM @selected v JOIN inspections i
 ON i.vehicle_regno=v.vehicleNumber OR (v.externalId IS NOT NULL AND i.vehicle_assetnum=v.externalId)
 WHERE i.status IN ('submitted','reviewed','approved')
 AND NOT EXISTS (
  SELECT 1 FROM vehicles other WHERE other.id<>v.id
   AND (i.vehicle_regno=other.vehicle_number
    OR (other.external_id IS NOT NULL AND i.vehicle_assetnum=other.external_id))
 )
 UNION ALL
 SELECT v.id,w.mileage_in,w.checked_in_at,'Workshop check-in' FROM @selected v JOIN workshop_jobs w ON w.vehicle_id=v.id
 UNION ALL
 SELECT v.id,w.mileage_out,w.completed_at,'Workshop completion' FROM @selected v JOIN workshop_jobs w ON w.vehicle_id=v.id
 UNION ALL
 SELECT v.id,s.last_service_km,s.last_service_date,'Imported servicing' FROM @selected v JOIN vehicle_servicing s ON s.vehicle_id=v.id
 UNION ALL
 SELECT legacy.vehicleId,legacy.lastKm,legacy.lastDate,'Imported fleet servicing' FROM @legacy legacy
) readings
WHERE readings.km IS NOT NULL AND readings.km>=0 AND readings.readingDate IS NOT NULL
 AND CONVERT(date,readings.readingDate)<=CONVERT(date,@today,23)
ORDER BY date DESC,km DESC,source;
SELECT CONVERT(varchar(36),h.id) id,h.category,CONVERT(varchar(10),h.completion_date,23) date,h.km,h.outcome,h.notes,
 COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)),''),NULLIF(LTRIM(RTRIM(u.email)),''),
  'Unknown user (#'+CONVERT(nvarchar(30),h.actor_id)+')') performedBy
FROM fc_maintenance_history h JOIN @selected v ON h.vehicle_id=v.id LEFT JOIN users u ON u.id=h.actor_id
WHERE @vehicleId IS NOT NULL ORDER BY h.completion_date DESC,h.created_at DESC,h.id;
`;
