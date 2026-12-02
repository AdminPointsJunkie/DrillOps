ALTER TABLE public.boreholes ADD COLUMN IF NOT EXISTS site_name text;
ALTER TABLE public.boreholes ADD CONSTRAINT boreholes_site_name_check CHECK (site_name IS NULL OR site_name IN ('New Burton','Broadlea','Ironbark No.1','Carborough Downs'));
COMMENT ON COLUMN public.boreholes.site_name IS 'Mine site, separate from the individual drill-pad site_id and campaign access scope.';
-- Only unambiguous existing ARGO NR campaign names are mapped. Mixed BCC/Broadlea names remain unassigned.
UPDATE public.boreholes b SET site_name=CASE b.project WHEN 'Ironbark' THEN 'Ironbark No.1' WHEN 'Carborough Downs' THEN 'Carborough Downs' WHEN 'BROADLEA FUGITIVIE EMISSIONS' THEN 'Broadlea' END
FROM public.business_workspaces w WHERE w.id=b.workspace_id AND lower(w.name)='argo nr' AND b.site_name IS NULL AND b.project IN ('Ironbark','Carborough Downs','BROADLEA FUGITIVIE EMISSIONS');
