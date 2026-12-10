-- The caller locks the active library and validated import for the whole transaction.
-- Retain active row numbers so saved corrections and links remain valid.
CREATE TEMP TABLE merge_versions ON COMMIT DROP AS
SELECT source_project,borehole,min(version) FILTER(WHERE import_id=%(active)s) AS prior,
 min(version) FILTER(WHERE import_id=%(incoming)s) AS incoming
FROM borehole_library_headers WHERE import_id IN (%(active)s,%(incoming)s)
GROUP BY source_project,borehole HAVING count(*) FILTER(WHERE import_id=%(active)s)=1
 AND count(*) FILTER(WHERE import_id=%(incoming)s)=1
 AND min(version)<>max(version);

CREATE TEMP TABLE merge_rows ON COMMIT DROP AS
WITH patches AS (
  SELECT sheet,source_row,jsonb_object_agg(column_name,value) AS patch
  FROM borehole_library_cells WHERE import_id=%(active)s GROUP BY sheet,source_row
), rows AS (
  SELECT import_id,source_project,borehole,version,'Borehole Header'::text sheet,source_row,fields
  FROM borehole_library_headers WHERE import_id IN (%(active)s,%(incoming)s)
  UNION ALL
  SELECT import_id,source_project,borehole,version,sheet,source_row,fields
  FROM borehole_library_records WHERE import_id IN (%(active)s,%(incoming)s)
), effective AS (
  SELECT r.import_id,r.source_project,r.borehole,coalesce(v.prior,r.version) version,r.sheet,r.source_row,
  CASE WHEN v.prior IS NOT NULL AND r.fields ? 'Borehole Version'
    THEN jsonb_set(r.fields,'{Borehole Version}',to_jsonb(v.prior)) ELSE r.fields END || coalesce(p.patch,'{}') AS vals
  FROM rows r LEFT JOIN merge_versions v ON r.import_id=%(incoming)s AND v.source_project=r.source_project AND v.borehole=r.borehole AND v.incoming=r.version
  LEFT JOIN patches p ON r.import_id=%(active)s AND p.sheet=r.sheet AND p.source_row=r.source_row
)
SELECT *,import_id=%(incoming)s AS incoming,
  CASE sheet WHEN 'Borehole Header' THEN ARRAY[]::text[]
    WHEN 'Water Observation' THEN ARRAY[vals->>'TestDepth',vals->>'TestDate',vals->>'SampleNo']
    WHEN 'Sample Dispatch' THEN ARRAY[vals->>'SampleNo']
    WHEN 'Point Loads' THEN ARRAY[vals->>'FromDepth',vals->>'ToDepth',CASE WHEN vals->>'TestId' ~ '^[0-9]+$' THEN coalesce(nullif(ltrim(vals->>'TestId','0'),''),'0') ELSE vals->>'TestId' END,vals->>'SampleNo']
    ELSE ARRAY[vals->>'FromDepth',vals->>'ToDepth'] END AS identity
FROM effective;

CREATE INDEX ON merge_rows(incoming,sheet,source_project,borehole,version,source_row);
ANALYZE merge_rows;

CREATE TEMP TABLE merge_groups ON COMMIT DROP AS
SELECT sheet,source_project,borehole,version,identity,
 count(*) FILTER (WHERE incoming) AS new_count,count(*) FILTER (WHERE NOT incoming) AS old_count,
 min(source_row) FILTER (WHERE NOT incoming) AS old_row
FROM merge_rows GROUP BY sheet,source_project,borehole,version,identity;

CREATE TEMP TABLE merge_matches ON COMMIT DROP AS
WITH holes AS (
 SELECT sheet,source_project,borehole,version,sum(old_count) AS old_rows,
 sum(new_count) AS new_rows,min(old_row) AS only_old,
 bool_or(old_count>0 AND array_remove(identity,NULL)=ARRAY[]::text[]) AS old_blank_key,
 bool_or(old_count>0 AND new_count=0) AS prior_unmatched
 FROM merge_groups GROUP BY sheet,source_project,borehole,version
)
SELECT r.*,CASE WHEN g.old_count=1 AND g.new_count=1 THEN g.old_row
  WHEN h.old_rows=1 AND h.new_rows=1 AND
    (array_remove(r.identity,NULL)=ARRAY[]::text[] OR h.old_blank_key) THEN h.only_old END AS target_row,
 (g.old_count=0 AND (h.old_rows=0 OR (g.new_count=1 AND NOT h.prior_unmatched
   AND array_remove(r.identity,NULL)<>ARRAY[]::text[]))) AS appendable
FROM merge_rows r JOIN merge_groups g USING(sheet,source_project,borehole,version,identity)
JOIN holes h USING(sheet,source_project,borehole,version) WHERE r.incoming;

-- For repeated intervals, consume identical payloads first. Occurrence order is
-- used only among indistinguishable copies. A final one-to-one remainder is comparable.
CREATE TEMP TABLE merge_repeated ON COMMIT DROP AS
WITH candidates AS (
 SELECT r.*, (SELECT jsonb_object_agg(k,btrim(v,E' \t\r\n')) FROM jsonb_each_text(r.vals) e(k,v)
   WHERE k NOT IN ('Project','Borehole','Borehole Version') AND nullif(btrim(v,E' \t\r\n'),'') IS NOT NULL) AS payload
 FROM merge_rows r JOIN merge_groups g USING(sheet,source_project,borehole,version,identity)
 WHERE g.new_count>0 AND g.old_count>0 AND (g.new_count>1 OR g.old_count>1)
)
SELECT *,row_number() OVER(PARTITION BY sheet,source_project,borehole,version,identity,payload,incoming
 ORDER BY source_row) occurrence FROM candidates;

CREATE TEMP TABLE merge_pairs ON COMMIT DROP AS
SELECT n.sheet,n.source_project,n.borehole,n.version,n.identity,n.source_row,o.source_row AS target_row
FROM merge_repeated n JOIN merge_repeated o USING(sheet,source_project,borehole,version,identity,occurrence)
WHERE n.incoming AND NOT o.incoming AND n.payload IS NOT DISTINCT FROM o.payload;

INSERT INTO merge_pairs
SELECT r.sheet,r.source_project,r.borehole,r.version,r.identity,
 min(r.source_row) FILTER(WHERE r.incoming),min(r.source_row) FILTER(WHERE NOT r.incoming)
FROM merge_repeated r WHERE NOT EXISTS (
 SELECT 1 FROM merge_pairs p WHERE p.sheet=r.sheet AND
 ((r.incoming AND p.source_row=r.source_row) OR (NOT r.incoming AND p.target_row=r.source_row)))
GROUP BY r.sheet,r.source_project,r.borehole,r.version,r.identity
HAVING count(*) FILTER(WHERE r.incoming)=1 AND count(*) FILTER(WHERE NOT r.incoming)=1;

UPDATE merge_matches m SET target_row=p.target_row FROM merge_pairs p
WHERE m.sheet=p.sheet AND m.source_row=p.source_row AND m.target_row IS NULL;
ANALYZE merge_matches;

CREATE TEMP TABLE merge_cells ON COMMIT DROP AS
SELECT m.sheet,m.borehole,m.version,m.source_project,m.target_row,m.source_row,e.key,e.value,
 d.vals->e.key AS previous,
 CASE WHEN nullif(btrim(d.vals->>e.key,E' \t\r\n'),'') IS NULL THEN 'fill'
      WHEN e.value=d.vals->e.key OR btrim(m.vals->>e.key,E' \t\r\n')=btrim(d.vals->>e.key,E' \t\r\n') THEN 'equal'
      WHEN e.key IN ('Easting','Northing','Elevation') THEN
        CASE WHEN m.vals->>e.key ~ '^[+-]?([0-9]+|[0-9]{1,3}(,[0-9]{3})+)([.][0-9]+)?$'
              AND d.vals->>e.key ~ '^[+-]?([0-9]+|[0-9]{1,3}(,[0-9]{3})+)([.][0-9]+)?$'
             THEN CASE WHEN replace(m.vals->>e.key,',','')::numeric=replace(d.vals->>e.key,',','')::numeric
                       THEN 'equal' ELSE 'conflict' END ELSE 'conflict' END
      WHEN e.key IN ('TestId','TimeStarted','TimeCompleted') AND m.vals->>e.key ~ '^[0-9]+$' AND d.vals->>e.key ~ '^[0-9]+$'
        AND ltrim(m.vals->>e.key,'0')=ltrim(d.vals->>e.key,'0') THEN 'equal'
      ELSE 'conflict' END AS outcome
FROM merge_matches m JOIN merge_rows d ON NOT d.incoming AND d.sheet=m.sheet AND d.source_project=m.source_project
 AND d.borehole=m.borehole AND d.version=m.version AND d.source_row=m.target_row
CROSS JOIN LATERAL jsonb_each(m.vals) e
WHERE e.key NOT IN ('Project','Borehole','Borehole Version') AND nullif(btrim(m.vals->>e.key,E' \t\r\n'),'') IS NOT NULL;

CREATE TEMP TABLE merge_additions ON COMMIT DROP AS
WITH maxima AS (SELECT sheet,max(source_row) last_row FROM merge_rows WHERE NOT incoming GROUP BY sheet)
SELECT m.*,CASE WHEN m.source_row=0 THEN 0 ELSE coalesce(x.last_row,1)+
 row_number() OVER (PARTITION BY m.sheet ORDER BY m.source_row,m.source_project,m.borehole,m.version) END AS assigned
FROM merge_matches m LEFT JOIN maxima x USING(sheet)
WHERE (m.target_row IS NULL AND m.appendable) OR (m.target_row=0 AND m.source_row>0);

INSERT INTO borehole_library_headers(import_id,workspace_id,business_project_id,campaign_id,source_project,borehole,version,source_row,fields)
SELECT j.id,j.workspace_id,j.business_project_id,j.campaign_id,a.source_project,a.borehole,a.version,a.assigned,a.vals
FROM merge_additions a JOIN borehole_library_imports j ON j.id=%(active)s
WHERE a.sheet='Borehole Header' ON CONFLICT(import_id,source_project,borehole,version)
DO UPDATE SET source_row=excluded.source_row,fields=excluded.fields WHERE borehole_library_headers.source_row=0;

INSERT INTO borehole_library_records(import_id,workspace_id,business_project_id,campaign_id,source_project,borehole,version,sheet,source_row,from_depth,to_depth,fields)
SELECT j.id,j.workspace_id,j.business_project_id,j.campaign_id,a.source_project,a.borehole,a.version,a.sheet,a.assigned,r.from_depth,r.to_depth,a.vals
FROM merge_additions a JOIN borehole_library_imports j ON j.id=%(active)s
JOIN borehole_library_records r ON r.import_id=%(incoming)s AND r.sheet=a.sheet AND r.source_row=a.source_row;

INSERT INTO borehole_library_cells(import_id,workspace_id,business_project_id,sheet,source_row,column_name,value)
SELECT j.id,j.workspace_id,j.business_project_id,c.sheet,c.target_row,c.key,c.value
FROM merge_cells c JOIN borehole_library_imports j ON j.id=%(active)s
WHERE c.outcome='fill' AND c.target_row>0
ON CONFLICT(import_id,sheet,source_row,column_name) DO UPDATE SET value=excluded.value,
 revision=borehole_library_cells.revision+1,updated_at=now();

-- Keep raw-row readers and depth indexes in sync with the cells filled by this import.
CREATE TEMP TABLE merge_patches ON COMMIT DROP AS
SELECT sheet,target_row,jsonb_object_agg(key,value) patch
FROM merge_cells WHERE outcome='fill' AND target_row>0 GROUP BY sheet,target_row;

UPDATE borehole_library_headers h SET fields=h.fields||p.patch FROM merge_patches p
WHERE h.import_id=%(active)s AND p.sheet='Borehole Header' AND h.source_row=p.target_row;
UPDATE borehole_library_records r SET fields=r.fields||p.patch,
 from_depth=coalesce(r.from_depth,src.from_depth),to_depth=coalesce(r.to_depth,src.to_depth)
FROM merge_patches p JOIN merge_matches m ON m.sheet=p.sheet AND m.target_row=p.target_row
JOIN borehole_library_records src ON src.import_id=%(incoming)s AND src.sheet=m.sheet AND src.source_row=m.source_row
WHERE r.import_id=%(active)s AND r.sheet=p.sheet AND r.source_row=p.target_row;

WITH totals AS (
 SELECT count(*) FILTER (WHERE outcome='equal') unchanged,
 count(*) FILTER (WHERE outcome='fill') filled,
 count(*) FILTER (WHERE outcome='conflict') conflicts FROM merge_cells
)
SELECT totals.*,(SELECT count(*) FROM merge_versions) version_differences,(SELECT count(*) FROM merge_additions) added_rows,
 (SELECT count(*) FROM merge_matches WHERE target_row IS NULL AND NOT appendable) held_rows,
 (SELECT jsonb_object_agg(sheet,counts) FROM (
   SELECT sheet,jsonb_object_agg(key,n) counts FROM (
     SELECT sheet,key,count(*) n FROM merge_cells WHERE outcome='conflict' GROUP BY sheet,key
   ) fields GROUP BY sheet
 ) sheets) AS conflicts_by_field FROM totals;
