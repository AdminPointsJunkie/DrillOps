-- Add the requested activity to ARGO NR's Mitchells library, preserving the
-- existing logger standby rate, rate year and workspace/project/campaign scope.
-- Safe to rerun; does not change existing rates or saved report activities.
INSERT INTO public.hourly_rates
    (contractor, year, code, description, rate, unit,
     workspace_id, business_project_id, campaign_id)
SELECT parent.contractor, parent.year, 'H_Standby_Logger_Verticality',
       'Standby — Logger Verticality Check', parent.rate, parent.unit,
       parent.workspace_id, parent.business_project_id, parent.campaign_id
FROM public.hourly_rates parent
WHERE parent.workspace_id='a7ecd88b-8ba9-4c5f-80c8-872fcc50f34f'
  AND parent.contractor='Mitchells Drilling'
  AND parent.code='H_Standby_Logger'
  AND NOT EXISTS (
    SELECT 1 FROM public.hourly_rates existing
    WHERE existing.workspace_id=parent.workspace_id
      AND existing.contractor=parent.contractor AND existing.year=parent.year
      AND existing.business_project_id IS NOT DISTINCT FROM parent.business_project_id
      AND existing.campaign_id IS NOT DISTINCT FROM parent.campaign_id
      AND existing.code='H_Standby_Logger_Verticality'
  )
RETURNING id, contractor, year, code, description, rate, unit, workspace_id;
