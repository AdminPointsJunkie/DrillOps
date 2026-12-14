-- Keep the existing standby codes and charges; make the three purposes explicit.
UPDATE public.hourly_rates
SET description=CASE code
    WHEN 'H_Standby_Logger' THEN 'Standby — waiting for logger to arrive'
    WHEN 'H_Standby_Logging' THEN 'Standby — logger end-of-hole (EOH) logging'
END
WHERE workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f'
  AND contractor='Mitchells Drilling'
  AND code IN ('H_Standby_Logger','H_Standby_Logging')
RETURNING id,year,code,description,rate,unit;
