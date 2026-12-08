// AutoCAD can allocate new container handles for an unused, empty anonymous
// block when reopening a drawing. This only canonicalizes comparison text;
// it never writes a drawing and never relaxes POINT/entity handle identity.
const value = (record, code) => record.groups.filter(p => p.code === code);
const one = (record, code) => {
  const values = value(record, code);
  if (values.length !== 1) throw new Error('Empty CAD block identity is missing or duplicated.');
  return values[0];
};
const handle = pair => {
  const result = pair.value.trim().toUpperCase();
  if (!/^[A-F0-9]+$/.test(result) || /^0+$/.test(result)) throw new Error('Empty CAD block handle is invalid.');
  return result;
};
const referenceCode = code => (code >= 320 && code <= 369) || (code >= 390 && code <= 399) || code === 480 || code === 481 || code === 1005;
function parse(text) {
  if (typeof text !== 'string') throw new Error('CAD comparison requires DXF text.');
  const newline = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/);
  const length = lines.length - (lines.at(-1) === '' ? 1 : 0);
  if (length % 2) throw new Error('CAD comparison has an incomplete DXF pair.');
  const records = []; let section = null, current = null;
  const finish = () => { if (current) records.push(current); current = null; };
  for (let i = 0; i < length; i += 2) {
    const code = Number(lines[i].trim()), raw = lines[i + 1];
    if (!Number.isInteger(code) || code < 0 || code > 1071) throw new Error('CAD comparison has an invalid DXF code.');
    if (code === 0 && raw.trim() === 'SECTION') {
      finish();
      if (Number(lines[i + 2]?.trim()) !== 2) throw new Error('CAD section identity is missing.');
      section = lines[i + 3].trim(); i += 2;
      current = {section, type: '$SECTION', groups: []};
    } else if (code === 0 && raw.trim() === 'ENDSEC') { finish(); section = null; }
    else if (code === 0) { finish(); current = {section, type: raw.trim(), groups: []}; }
    else if (current) current.groups.push({code, value: raw, line: i + 1});
  }
  finish(); return {lines, newline, records};
}
export {parse as parseCadComparison};
function signatures(record, ignored) {
  return JSON.stringify(record.groups.filter(p => !ignored.includes(p.code)).map(p => [p.code, p.value]));
}
function candidate(snapshot, block) {
  const at = snapshot.records.indexOf(block), end = snapshot.records[at + 1];
  if (!end || end.section !== 'BLOCKS' || end.type !== 'ENDBLK') throw new Error('A regenerated anonymous CAD block contains geometry or is not closed.');
  const name = one(block, 2).value;
  if (!/^\*U[0-9]+$/.test(name) || one(block, 3).value !== name || Number(one(block, 70).value) !== 1 || one(block, 1).value !== '') throw new Error('Regenerated CAD block is not an ordinary anonymous empty container.');
  const definitions = snapshot.records.filter(r => r.section === 'TABLES' && r.type === 'BLOCK_RECORD' && value(r, 2).some(p => p.value === name));
  if (definitions.length !== 1) throw new Error('Regenerated empty CAD block has an ambiguous BLOCK_RECORD.');
  const definition = definitions[0], records = [definition, block, end], handles = records.map(r => handle(one(r, 5)));
  if (new Set(handles).size !== 3 || handle(one(block, 330)) !== handles[0] || handle(one(end, 330)) !== handles[0]) throw new Error('Regenerated empty CAD block owner does not match its BLOCK_RECORD.');
  return {name, definition, block, end, records, handles};
}
function isolated(snapshot, entry, allHandles) {
  const owned = new Map(entry.handles.map(h => [h, 0]));
  for (const record of snapshot.records) for (const pair of record.groups) {
    const id = pair.value.trim().toUpperCase();
    if ((pair.code === 5 || pair.code === 105) && record.section !== 'HEADER' && allHandles.has(id)) {
      if (!entry.records.includes(record) || pair.code !== 5 || !owned.has(id)) throw new Error('An empty CAD block handle is reused outside its container.');
      owned.set(id, owned.get(id) + 1);
    }
    if (referenceCode(pair.code) && allHandles.has(id)) {
      const ownLink = (record === entry.block || record === entry.end) && pair.code === 330 && id === entry.handles[0];
      if (!ownLink) throw new Error('A regenerated empty CAD block has an external handle reference.');
    }
    // A named INSERT, dimension, dictionary or other external reference also
    // prevents normalization, even when it addresses the block by name.
    if (pair.value === entry.name && !entry.records.includes(record)) throw new Error('A regenerated empty CAD block has an external name reference.');
  }
  if ([...owned.values()].some(count => count !== 1)) throw new Error('Empty CAD block handles are not unique.');
}

export function canonicalEmptyBlocks(beforeText, afterText) {
  const before = parse(beforeText), after = parse(afterText), normalizedBlocks = [];
  const starts = snapshot => snapshot.records.filter(r => r.section === 'BLOCKS' && r.type === 'BLOCK');
  const original = starts(before), staged = starts(after);
  for (const block of original) {
    const names = value(block, 2); if (names.length !== 1 || !/^\*U[0-9]+$/.test(names[0].value)) continue;
    const name = names[0].value, oldMatches = original.filter(r => value(r, 2).some(p => p.value === name)), matches = staged.filter(r => value(r, 2).some(p => p.value === name));
    if (oldMatches.length !== 1 || matches.length !== 1) continue; // Strict caller comparison rejects structural changes.
    const next = matches[0];
    const oldEnd = before.records[before.records.indexOf(block) + 1], newEnd = after.records[after.records.indexOf(next) + 1];
    const identities = (start, end) => JSON.stringify([start, end].map(r => r && r.groups.filter(p => p.code === 5 || p.code === 330).map(p => [p.code, p.value])));
    if (identities(block, oldEnd) === identities(next, newEnd)) continue;
    const a = candidate(before, block), b = candidate(after, next);
    if (signatures(a.definition, [5]) !== signatures(b.definition, [5]) || signatures(a.block, [5, 330]) !== signatures(b.block, [5, 330]) || signatures(a.end, [5, 330]) !== signatures(b.end, [5, 330])) throw new Error('A regenerated empty CAD block changed non-handle content.');
    const allHandles = new Set([...a.handles, ...b.handles]); isolated(before, a, allHandles); isolated(after, b, allHandles);
    for (let i = 0; i < 3; i++) after.lines[one(b.records[i], 5).line] = one(a.records[i], 5).value;
    after.lines[one(b.block, 330).line] = one(a.block, 330).value;
    after.lines[one(b.end, 330).line] = one(a.end, 330).value;
    normalizedBlocks.push({name, beforeHandles: a.handles, afterHandles: b.handles});
  }
  return {beforeText, afterText: normalizedBlocks.length ? after.lines.join(after.newline) : afterText, normalizedCount: normalizedBlocks.length, normalizedBlocks};
}
