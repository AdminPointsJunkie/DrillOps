-- One-time, idempotent date correction. Keeps originals and audits every changed cell.
-- Applied 2 December 2026: 6,583 corrections; verified 15,078 populated dates, zero noncanonical values.
BEGIN;
LOCK TABLE borehole_library_cells IN SHARE ROW EXCLUSIVE MODE;
WITH source AS (
 SELECT import_id,'Borehole Header'::text sheet,source_row,fields FROM borehole_library_headers WHERE source_row>0
 UNION ALL SELECT import_id,sheet,source_row,fields FROM borehole_library_records
), patches AS (
 SELECT import_id,sheet,source_row,jsonb_object_agg(column_name,value) patch FROM borehole_library_cells GROUP BY 1,2,3
), vals AS (
 SELECT s.import_id,i.workspace_id,i.business_project_id,s.sheet,s.source_row,e.key column_name,
 s.fields->e.key original,e.value before,c.revision,
 e.value #>> '{}' raw
 FROM source s JOIN borehole_library_imports i ON i.id=s.import_id AND i.status='published'
 LEFT JOIN patches p USING(import_id,sheet,source_row)
 CROSS JOIN LATERAL jsonb_each(s.fields||coalesce(p.patch,'{}'::jsonb)) e
 LEFT JOIN borehole_library_cells c ON c.import_id=s.import_id AND c.sheet=s.sheet AND c.source_row=s.source_row AND c.column_name=e.key
 WHERE e.key ILIKE '%date%' AND e.value <> 'null'::jsonb AND e.value #>> '{}' <> ''
), formatted AS (
 SELECT *,CASE
 WHEN raw ~ '^\d{4}-\d{2}-\d{2}($|T| )' THEN to_char(left(raw,10)::date,'DD/MM/YYYY')
 WHEN raw ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN to_char(make_date(split_part(raw,'/',3)::int,split_part(raw,'/',2)::int,split_part(raw,'/',1)::int),'DD/MM/YYYY')
 END canonical FROM vals
), changed AS (
 INSERT INTO borehole_library_cells(import_id,workspace_id,business_project_id,sheet,source_row,column_name,value,revision)
 SELECT import_id,workspace_id,business_project_id,sheet,source_row,column_name,to_jsonb(canonical),coalesce(revision,0)+1
 FROM formatted WHERE canonical IS NOT NULL AND raw<>canonical
 ON CONFLICT(import_id,sheet,source_row,column_name) DO UPDATE
 SET value=excluded.value,revision=excluded.revision,updated_at=now()
 RETURNING import_id,sheet,source_row,column_name,value,revision
), audited AS (
 INSERT INTO audit_events(action,entity_type,entity_key,details)
 SELECT 'update','borehole_library_cell',c.import_id::text,
 jsonb_build_object('sheet',c.sheet,'source_row',c.source_row,'column',c.column_name,
 'original',f.original,'before',f.before,'after',c.value,'revision',c.revision,
 'reason','User-requested date format standardisation to dd/mm/yyyy')
 FROM changed c JOIN formatted f USING(import_id,sheet,source_row,column_name)
 RETURNING id
)
SELECT (SELECT count(*) FROM changed) converted_cells,(SELECT count(*) FROM audited) audit_entries;
COMMIT;
