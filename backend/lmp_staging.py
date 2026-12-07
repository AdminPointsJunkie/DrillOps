"""Editable OCR staging and explicit, audited selection into LMP production."""
import copy
import json
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from business_platform import current_business_scope
from earthworks_api import body, identifier
from lmp_model import validate
from security import current_auth_user


def scope_required():
    scope=current_business_scope.get()
    if not scope: raise HTTPException(409,'Select a company workspace')
    return scope


def can_edit(scope,page):
    return scope.admin or str(page['business_project_id']) in scope.write_projects or str(page['campaign_id']) in scope.write_campaigns


def normalized(source):
    document=validate(source)
    for old,row in zip(source['rows'],document['rows']):
        imported=old.get('imported',False)
        if type(imported) is not bool: raise ValueError('imported must be true/false')
        row['imported']=imported
    return document


def page_requests(payload,importing=False):
    pages=payload.get('pages') if isinstance(payload,dict) else None
    if not isinstance(pages,list) or not 1<=len(pages)<=100:
        raise HTTPException(400,'Select 1 to 100 source pages per operation')
    seen=set(); result=[]
    for item in pages:
        if not isinstance(item,dict): raise HTTPException(400,'Invalid page request')
        pid=identifier(item.get('id'))
        if pid in seen: raise HTTPException(400,'A source page can appear only once')
        seen.add(pid)
        if type(item.get('revision')) is not int or item['revision']<1:
            raise HTTPException(400,'Each page requires its current revision')
        entry={**item,'id':pid}
        if importing:
            indices=item.get('row_indices')
            if not isinstance(indices,list) or not indices or len(indices)>100 or any(type(i) is not int or i<0 for i in indices):
                raise HTTPException(400,'Select valid zero-based activity row indices')
            if len(set(indices))!=len(indices): raise HTTPException(400,'An activity can be selected only once')
        result.append(entry)
    # Consistent lock ordering avoids deadlocks between overlapping bulk edits.
    return sorted(result,key=lambda p:p['id'])


def create_staging_router(get_conn):
    router=APIRouter()

    def locked_page(cur,scope,item):
        cur.execute('SELECT p.*,i.filename FROM eos_lmp_pages p JOIN eos_lmp_imports i ON i.id=p.import_id WHERE p.workspace_id=%s AND p.id=%s FOR UPDATE OF p',(scope.workspace_id,item['id']))
        row=cur.fetchone()
        if not row: raise HTTPException(404,'Page not found or access denied')
        page=dict(row)
        if not can_edit(scope,page): raise HTTPException(403,'Editor access is required')
        if page['state']!='ready': raise HTTPException(409,'Extract this LMP page before editing or importing')
        if page['revision']!=item['revision']:
            raise HTTPException(409,'A source page changed. Refresh staging before saving or importing; no changes were applied.')
        return page

    def persist(cur,page,document,actor,action,indices=None):
        event={'revision':page['revision'],'document':page['document'],'actor':actor,
               'action':action,'at':datetime.now(timezone.utc).isoformat()}
        if indices is not None: event['row_indices']=indices
        history=(page.get('history') or [])+[event]
        cur.execute('UPDATE eos_lmp_pages SET document=%s,revision=revision+1,history=%s,updated_at=now() WHERE id=%s',
                    (json.dumps(document),json.dumps(history),page['id']))
        return {'id':str(page['id']),'revision':page['revision']+1,'document':document}

    @router.get('/staging')
    def staging(after:str='',limit:int=Query(100,ge=1,le=500)):
        scope=scope_required(); cursor=identifier(after) if after else ''
        with get_conn() as conn,conn.cursor() as cur:
            cur.execute("SELECT p.id,p.import_id,p.business_project_id,p.campaign_id,p.page_number,p.state,p.revision,p.error,p.document,i.filename FROM eos_lmp_pages p JOIN eos_lmp_imports i ON i.id=p.import_id WHERE p.workspace_id=%s AND p.state='ready' AND (%s='' OR p.id>NULLIF(%s,'')::uuid) ORDER BY p.id LIMIT %s",(scope.workspace_id,cursor,cursor,limit+1))
            rows=[dict(r) for r in cur.fetchall()]
        pages=[]
        for row in rows[:limit]:
            pages.append({**{k:row[k] for k in ['page_number','state','revision','error','filename']},
                          'id':str(row['id']),'import_id':str(row['import_id']),
                          'document':normalized(row['document']),'can_edit':can_edit(scope,row)})
        return {'pages':pages,'next':str(rows[limit-1]['id']) if len(rows)>limit else None}

    @router.post('/staging/save')
    async def save(request:Request):
        """Save draft edits, appended activities and reversible removal of unimported rows."""
        scope=scope_required(); items=page_requests(await body(request)); auth=current_auth_user(request)
        actor=auth.canonical_id or auth.user_id
        with get_conn() as conn,conn.cursor() as cur:
            prepared=[]
            for item in items:
                page=locked_page(cur,scope,item); source=copy.deepcopy(item.get('document'))
                previous_rows=page['document']['rows']
                if not isinstance(source,dict) or not isinstance(source.get('rows'),list) or len(source['rows'])<len(previous_rows):
                    raise HTTPException(400,'Keep existing rows in their original positions; append new rows at the end')
                # Import state is server-owned. Ordinary edits cannot bypass Import selected rows.
                # Existing indices stay reserved, including removed rows. Added activities start staged.
                for index,row in enumerate(source['rows']):
                    if not isinstance(row,dict): raise HTTPException(400,'Invalid activity row')
                    row['imported']=previous_rows[index].get('imported',False) if index<len(previous_rows) else False
                    if row['imported'] and row.get('removed',False):
                        raise HTTPException(400,'Imported rows cannot be removed from staging')
                try: document=normalized(source)
                except ValueError as e: raise HTTPException(400,str(e))
                prepared.append((page,document))
            # Validate every page before making any write, within a single transaction.
            results=[persist(cur,p,d,actor,'staging_save') for p,d in prepared]; conn.commit()
        return {'pages':results,'saved_pages':len(results)}

    @router.post('/staging/import')
    async def import_selected(request:Request):
        scope=scope_required();items=page_requests(await body(request),True);auth=current_auth_user(request)
        actor=auth.canonical_id or auth.user_id
        with get_conn() as conn,conn.cursor() as cur:
            prepared=[]; count=0; results=[]
            for item in items:
                page=locked_page(cur,scope,item); document=normalized(page['document'])
                if any(i>=len(document['rows']) for i in item['row_indices']):
                    raise HTTPException(400,'Selected activity does not exist on its source page')
                if any(document['rows'][i].get('removed') for i in item['row_indices']):
                    raise HTTPException(400,'Restore removed rows before importing')
                new=[i for i in item['row_indices'] if not document['rows'][i]['imported']]
                for i in new: document['rows'][i]['imported']=True
                count+=len(new);prepared.append((page,document,new))
            for page,document,new in prepared:
                if new: results.append(persist(cur,page,document,actor,'staging_import',new))
                else: results.append({'id':str(page['id']),'revision':page['revision'],'document':document})
            conn.commit()
        # Importing records never approves their rates, quantities or unresolved handwriting.
        return {'pages':results,'imported_rows':count}

    return router
