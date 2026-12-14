/* EOS commercial workspaces. Source schedules and pricing endpoints stay unchanged. */
(() => {
  'use strict';
  if (WORKSPACE_APP !== 'eos') return;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const sections = ['Time Activities', 'Drilling Rates', 'MDR / MSE', 'Downhole Activities', 'Consumables', 'Equipment', 'Personnel', 'Miscellaneous', 'Bit Wear'];
  const states = new Map();
  const money = value => value == null || value === '' ? 'Needs price' : cur(Number(value));
  const rateCharge = row => {
    let value = row.charge_basis === 'at_cost' ? 'At cost'
      : row.charge_basis === 'cost_plus' ? 'Cost + ' + display(row.markup_percent) + '%'
      : row.charge_basis === 'not_applicable' ? 'Not applicable' : money(row.charge);
    if (row.additional_charges) value += ' + ' + row.additional_charges;
    if (row.estimated_charge != null) value += ' (estimate ' + money(row.estimated_charge) + '/' + (row.estimate_unit || row.unit || 'unit') + ')';
    return value;
  };
  const display = value => value == null || value === '' ? '—' : String(value);
  const badge = status => '<span class="contract-status ' + esc(contractStatusClass(status)) + '">' + esc(status || 'Not recorded') + '</span>';
  const scopeKey = () => [activeContractor, typeof eosScopeVersion === 'undefined' ? '' : eosScopeVersion, window.businessScopeLabel?.() || ''].join('|');
  const field = (key, label, type = 'text', required = false) => ({key, label, type, required});
  const contractFields = [field('name', 'Name', 'text', true), field('rig_type', 'Rig type'), field('category', 'Category'), field('depth_from', 'Depth from (m)', 'number'), field('depth_to', 'Depth to (m)', 'number'), field('unit', 'Unit', 'text', true), field('charge', 'Charge', 'number'), field('reference_name', 'Reference name'), field('cost_code', 'Cost code'), {...field('status', 'Status'), options: ['Active', 'Inactive', 'Review']}];
  const sourceRateFields = row => [field('name', 'Name'), field('package', 'Package'), field('rig_type', 'Rig type'), field('rig_no', 'Rig number'), field('category', 'Category'), field('depth_from', 'Depth from (m)'), field('depth_to', 'Depth to (m)'), field('unit', 'Unit'), field('charge_summary', 'Charge'), field('source_rate_name', 'Underlying contract rate'), field('source_cost_code', 'Source contract code'), field('conditions', 'Inclusions and conditions'), field('reference_name', 'Source reference'), field('cost_code', 'Cost code'), field('status', 'Status')].filter(f => row[f.key] != null && row[f.key] !== '');
  const sourceDocument = schedule => (schedule.rates || []).find(r => r.source_document)?.source_document;
  const scheduleRigLabel = schedule => [schedule.rig_no, schedule.rig_model].filter(Boolean).join(' · ') || sourceDocument(schedule)?.rig_assignment_summary || 'Rig not verified';
  function sourceConditions(document) {
    if (!document) return '';
    return '<details class="eos-source-conditions"><summary>Contract conditions and source</summary><p>' + esc([document.title, document.package, document.currency, document.tax_basis].filter(Boolean).join(' · ')) + '</p><ul>'
      + (Array.isArray(document.conditions) ? document.conditions : []).map(condition => '<li>' + esc(condition) + '</li>').join('') + '</ul></details>';
  }
  const libraryFields = {
    drilling: [field('bit_type', 'Drilling method', 'text', true), field('depth_from', 'Depth from (m)', 'number', true), field('depth_to', 'Depth to (m)', 'number', true), field('rate', 'Charge per metre', 'number', true)],
    hourly: [field('code', 'Reference code', 'text', true), field('description', 'Description'), field('rate', 'Charge', 'number', true), field('unit', 'Unit', 'text', true)],
    consumables: [field('product', 'Product', 'text', true), field('description', 'Description'), field('unit_price', 'Charge per unit', 'number', true), field('unit', 'Unit', 'text', true)]
  };

  // A modal side sheet keeps edits separate from browsing; cancel never writes a rate.
  const drawer = document.createElement('dialog');
  drawer.id = 'eos-rate-drawer'; drawer.className = 'eos-rate-drawer';
  drawer.setAttribute('aria-labelledby', 'eos-rate-drawer-title');
  document.body.append(drawer);
  function openRate(config, row, create = false) {
    const key = scopeKey(), editable = !!config.save;
    const fields = config.fields ? config.fields(row) : contractFields;
    const source = row.source || row;
    drawer.innerHTML = '<form><header><div><small>' + esc(config.title) + '</small><h2 id="eos-rate-drawer-title">' + (create ? 'Add rate' : editable ? 'Edit rate' : 'Rate details') + '</h2></div><button type="button" class="btn-ghost" data-close aria-label="Close rate details">✕</button></header>'
      + '<div class="eos-rate-fields">' + (config.notice ? '<p class="eos-rate-notice">' + esc(config.notice) + '</p>' : '')
      + fields.map(f => '<label><span>' + esc(f.label) + (f.required && editable ? ' *' : '') + '</span>' + (editable
        ? f.options ? '<select name="' + f.key + '">' + f.options.map(v => '<option' + (v === source[f.key] ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select>'
        : '<input name="' + f.key + '" type="' + f.type + '"' + (f.type === 'number' ? ' step="any" min="0"' : '') + (f.required ? ' required' : '') + ' value="' + esc(source[f.key] ?? '') + '">'
        : '<output>' + esc(display(source[f.key])) + '</output>') + '</label>').join('')
      + '<p role="alert" class="eos-rate-error"></p></div><footer>' + (editable && !create && config.remove ? '<button type="button" class="btn-ghost" data-remove>Delete rate</button>' : '')
      + '<button type="button" class="btn-secondary" data-close>' + (editable ? 'Cancel' : 'Close') + '</button>' + (editable ? '<button type="submit" class="btn-primary">Save rate</button>' : '') + '</footer></form>';
    drawer.querySelectorAll('[data-close]').forEach(b => b.onclick = () => drawer.close());
    const error = message => { drawer.querySelector('[role="alert"]').textContent = message; };
    async function write(action) {
      if (key !== scopeKey()) { error('The workspace or contractor changed. Close this panel and reopen the rate.'); return; }
      drawer.querySelectorAll('button').forEach(b => b.disabled = true);
      try { await action(); drawer.close(); if (key !== scopeKey()) return; await config.reload(); toast('Rate saved'); }
      catch (e) { error(e.message || 'The rate could not be saved. Your changes remain here.'); }
      finally { drawer.querySelectorAll('button').forEach(b => b.disabled = false); }
    }
    drawer.querySelector('form').onsubmit = event => {
      event.preventDefault(); if (!editable) return;
      const data = new FormData(event.currentTarget), payload = {};
      for (const f of fields) {
        const value = String(data.get(f.key) ?? '').trim();
        payload[f.key] = f.type === 'number' ? value === '' ? null : Number(value) : value;
        if (f.type === 'number' && value && (!Number.isFinite(payload[f.key]) || payload[f.key] < 0)) { error(f.label + ' must be a valid non-negative number.'); return; }
      }
      if (payload.depth_from != null && payload.depth_to != null && payload.depth_to <= payload.depth_from) { error('Depth to must be greater than depth from.'); return; }
      write(() => config.save(row, payload, create));
    };
    drawer.querySelector('[data-remove]')?.addEventListener('click', () => {
      if (confirm('Delete this rate?')) write(() => config.remove(row));
    });
    drawer.showModal();
  }
  async function send(url, method, payload) {
    const response = await fetch(API + url, {method, headers: {'Content-Type': 'application/json'}, ...(payload ? {body: JSON.stringify(payload)} : {})});
    if (!response.ok) throw new Error('The rate could not be saved. Please check your access and try again.');
  }

  function render(host, config) {
    if (!host) return;
    let state = states.get(config.key);
    if (!state) { state = {section: config.defaultSection || 'Time Activities', search: '', status: '', page: 1, size: 25, descending: false}; states.set(config.key, state); }
    const categories = config.sections || sections;
    if (!categories.includes(state.section)) state.section = categories[0];
    host.classList.add('eos-rate-workspace');
    host.innerHTML = '<div class="contract-detail"><div class="contract-summary"><div class="contract-summary-title"><h2>' + esc(config.title) + '</h2>' + (config.status ? badge(config.status) : '') + '</div><div class="contract-summary-meta">' + (config.meta || '') + '</div>'
      + (config.notice ? '<p class="eos-rate-notice">' + esc(config.notice) + '</p>' : '') + (config.actions || '') + '</div>'
      + '<nav class="contract-side" aria-label="Rate categories">' + categories.map(section => '<button type="button" data-section="' + esc(section) + '" class="' + (state.section === section ? 'active' : '') + '" aria-pressed="' + (state.section === section) + '"><span>' + esc(section) + '</span><small>' + config.rows.filter(r => r.section === section).length + '</small></button>').join('') + '</nav>'
      + '<div class="contract-main"><div class="contract-main-head"><h3>' + esc(state.section) + '</h3>' + (config.newRow && state.section !== 'MDR / MSE' && (!config.canAdd || config.canAdd(state.section)) ? '<button type="button" class="btn-primary" data-add>Add rate</button>' : '') + '</div>'
      + '<div class="eos-rate-toolbar"><input type="search" class="management-search" aria-label="Search rates" placeholder="Search by name or code" value="' + esc(state.search) + '"><details class="eos-rate-filters"><summary>Filters</summary><label>Status<select aria-label="Rate status"><option value="">All statuses</option>' + [...new Set(config.rows.map(r => r.status).filter(Boolean))].map(status => '<option' + (status === state.status ? ' selected' : '') + '>' + esc(status) + '</option>').join('') + '</select></label></details><button class="btn-secondary" type="button" data-sort aria-label="Reverse rate name sort">Name ' + (state.descending ? '↓' : '↑') + '</button></div>'
      + '<div class="eos-rate-grid"></div><div class="eos-rate-pagination"></div></div></div>';
    host.querySelectorAll('[data-section]').forEach(button => button.onclick = () => { state.section = button.dataset.section; state.page = 1; render(host, config); });
    host.querySelector('input[type="search"]').oninput = event => { state.search = event.target.value; state.page = 1; drawRows(); };
    host.querySelector('[aria-label="Rate status"]').onchange = event => { state.status = event.target.value; state.page = 1; drawRows(); };
    host.querySelector('[data-sort]').onclick = () => { state.descending = !state.descending; render(host, config); };
    host.querySelector('[data-add]')?.addEventListener('click', () => openRate(config, config.newRow(state.section), true));
    config.bind?.(host);
    function drawRows() {
      const search = state.search.trim().toLowerCase(), drilling = state.section === 'Drilling Rates';
      const rows = config.rows.filter(r => r.section === state.section && (!state.status || r.status === state.status) && (!search || [r.name, r.rig_type, r.category, r.reference_name, r.cost_code, r.unit].join(' ').toLowerCase().includes(search)))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, {numeric: true}) * (state.descending ? -1 : 1) || Number(a.depth_from || 0) - Number(b.depth_from || 0));
      const pages = Math.max(1, Math.ceil(rows.length / state.size)); state.page = Math.min(state.page, pages);
      const visible = rows.slice((state.page - 1) * state.size, state.page * state.size);
      const headers = drilling ? ['Interval (m)', 'Unit', 'Charge', 'Reference name', 'Cost code', 'Status'] : ['Name', 'Rig type', 'Category', 'Charge', 'Unit', 'Reference name', 'Cost code', 'Status'];
      let previousGroup, body = '';
      visible.forEach((row, index) => {
        if (drilling && row.name !== previousGroup) { body += '<tr class="eos-rate-group"><th colspan="6" scope="rowgroup">' + esc(row.name) + '</th></tr>'; previousGroup = row.name; }
        const values = drilling ? [display(row.depth_from) + ' – ' + display(row.depth_to), row.unit, rateCharge(row), row.reference_name, row.cost_code, row.status]
          : [row.name, row.rig_type, row.category, rateCharge(row), row.unit, row.reference_name, row.cost_code, row.status];
        body += '<tr>' + values.map((value, i) => '<td>' + (i === 0 ? '<button type="button" class="management-link" data-rate-index="' + index + '">' + esc(display(value)) + '</button>' : i === values.length - 1 ? (value ? badge(value) : '—') : esc(display(value))) + '</td>').join('') + '</tr>';
      });
      const empty = state.section === 'MDR / MSE' ? 'No minimum drilling rate schedule is recorded in this source.' : 'No rates match this category and filters.';
      host.querySelector('.eos-rate-grid').innerHTML = '<div class="contract-rate-table"><table><thead><tr>' + headers.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' + (body || '<tr><td colspan="' + headers.length + '" class="contract-empty">' + empty + '</td></tr>') + '</tbody></table></div>';
      host.querySelectorAll('[data-rate-index]').forEach(button => button.onclick = () => openRate(config, visible[Number(button.dataset.rateIndex)]));
      const pagination = host.querySelector('.eos-rate-pagination');
      pagination.innerHTML = '<span>Page ' + state.page + ' of ' + pages + '</span><button type="button" class="btn-secondary" data-prev aria-label="Previous rate page"' + (state.page === 1 ? ' disabled' : '') + '>‹</button><button type="button" class="btn-secondary" data-next aria-label="Next rate page"' + (state.page === pages ? ' disabled' : '') + '>›</button><label>Rows per page <select aria-label="Rate rows per page">' + [25, 50, 100].map(n => '<option' + (n === state.size ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label><span class="eos-rate-count" role="status">Showing ' + rows.length + ' rates</span>';
      pagination.querySelector('[data-prev]').onclick = () => { state.page--; drawRows(); };
      pagination.querySelector('[data-next]').onclick = () => { state.page++; drawRows(); };
      pagination.querySelector('select').onchange = event => { state.size = Number(event.target.value); state.page = 1; drawRows(); };
    }
    drawRows();
  }
  window.EosRateWorkspace = {render};

  // Keep the register at the top level; opening a contract replaces it with its workspace.
  const contractHost = $('cost-contract-legacy');
  const register = document.createElement('div'); register.id = 'eos-contract-list';
  const detail = $('cost-contract-detail');
  [...contractHost.children].filter(node => node !== detail).forEach(node => register.append(node));
  contractHost.prepend(register);
  register.querySelector('.rate-library-panel').hidden = true;
  register.querySelector('.management-subtitle').textContent = 'Contract schedules for the selected contractor and workspace.';
  const libraryLink = document.createElement('button'); libraryLink.type = 'button'; libraryLink.className = 'btn-secondary'; libraryLink.textContent = 'Rate library';
  libraryLink.onclick = () => drawerNav(document.querySelector('.drawer-nav-item[data-page="rates"]'));
  register.querySelector('.management-head > div:last-child').prepend(libraryLink);
  const listFooter = document.createElement('div'); listFooter.className = 'eos-rate-pagination'; register.append(listFooter);
  let listPage = 1, listSize = 25, listSort = null, listDescending = false, contractRequest = 0;
  // Workspace context is populated by initializePortal after this module loads.
  let listScope = '';
  const listFilters = document.createElement('details'); listFilters.className = 'eos-rate-filters';
  listFilters.innerHTML = '<summary>Filters</summary><label>Project<select aria-label="Contract project"><option value="">All projects in view</option></select></label>';
  register.querySelector('.management-toolbar').append(listFilters);
  const projectFilter = listFilters.querySelector('select');
  projectFilter.onchange = () => { listPage = 1; renderCostContracts(); };
  const columns = document.createElement('details'); columns.className = 'eos-register-columns';
  columns.innerHTML = '<summary>Columns</summary><div>' + [...register.querySelectorAll('#cost-contract-register th')].map((th, index) => th.textContent ? '<label><input type="checkbox" data-column="' + index + '" checked' + (index === 0 ? ' disabled' : '') + '> ' + esc(th.textContent) + '</label>' : '').join('') + '</div>';
  register.querySelector('.management-toolbar').append(columns);
  const hiddenColumns = new Set();
  columns.querySelectorAll('input').forEach(input => input.onchange = () => { if (input.checked) hiddenColumns.delete(Number(input.dataset.column)); else hiddenColumns.add(Number(input.dataset.column)); renderCostContracts(); });
  $('cost-contract-search').oninput = () => { listPage = 1; renderCostContracts(); };
  const originalStatus = setCostContractStatus;
  setCostContractStatus = button => { listPage = 1; originalStatus(button); };
  const originalList = renderCostContracts;
  renderCostContracts = function () {
    if (listScope !== scopeKey()) { listScope = scopeKey(); projectFilter.value = ''; listPage = 1; }
    originalList();
    const body = $('cost-contract-body');
    const allRows = [...body.rows].filter(row => row.cells.length > 1);
    const project = projectFilter.value;
    const projectNames = [...new Set(allRows.map(row => row.cells[5].querySelector('span')?.textContent || ''))].filter(Boolean).sort();
    if (project && !projectNames.includes(project)) projectNames.push(project);
    projectFilter.innerHTML = '<option value="">All projects in view</option>' + projectNames.map(name => '<option' + (name === project ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
    const rows = allRows.filter(row => !project || row.cells[5].querySelector('span')?.textContent === project);
    allRows.forEach(row => row.hidden = !rows.includes(row));
    register.querySelectorAll('#cost-contract-register tr').forEach(row => [...row.cells].forEach((cell, index) => cell.hidden = hiddenColumns.has(index)));
    if (listSort != null) rows.sort((a, b) => {
      const av = a.cells[listSort].textContent, bv = b.cells[listSort].textContent;
      const comparison = [3, 4].includes(listSort) ? (Date.parse(av) || 0) - (Date.parse(bv) || 0) : av.localeCompare(bv, undefined, {numeric: true});
      return comparison * (listDescending ? -1 : 1);
    }).forEach(row => body.append(row));
    const pages = Math.max(1, Math.ceil(rows.length / listSize)); listPage = Math.min(listPage, pages);
    rows.forEach((row, index) => row.hidden = index < (listPage - 1) * listSize || index >= listPage * listSize);
    register.querySelectorAll('#cost-contract-register th').forEach((th, index) => th.setAttribute('aria-sort', listSort === index ? listDescending ? 'descending' : 'ascending' : 'none'));
    listFooter.innerHTML = '<span>Page ' + listPage + ' of ' + pages + '</span><button class="btn-secondary" type="button" data-prev aria-label="Previous contract page"' + (listPage === 1 ? ' disabled' : '') + '>‹</button><button class="btn-secondary" type="button" data-next aria-label="Next contract page"' + (listPage === pages ? ' disabled' : '') + '>›</button><label>Rows per page <select aria-label="Contract rows per page">' + [25, 50, 100].map(n => '<option' + (listSize === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label><span class="eos-rate-count">Showing ' + rows.length + ' cost contracts</span>';
    listFooter.querySelector('[data-prev]').onclick = () => { listPage--; renderCostContracts(); };
    listFooter.querySelector('[data-next]').onclick = () => { listPage++; renderCostContracts(); };
    listFooter.querySelector('select').onchange = event => { listSize = Number(event.target.value); listPage = 1; renderCostContracts(); };
    if (!selectedCostContractId) { register.hidden = false; detail.innerHTML = ''; }
  };
  [...register.querySelectorAll('#cost-contract-register th')].forEach((th, index) => {
    if (!th.textContent) return;
    const label = th.textContent; th.innerHTML = '<button type="button" class="eos-table-sort">' + esc(label) + ' ↕</button>';
    th.querySelector('button').onclick = () => { listDescending = listSort === index ? !listDescending : false; listSort = index; listPage = 1; renderCostContracts(); };
  });
  window.closeEosContract = function () { contractRequest++; selectedCostContractId = null; costContractRatesData = []; detail.innerHTML = ''; register.hidden = false; };
  const originalLoadContracts = loadCostContracts;
  loadCostContracts = async function () { drawer.close(); if (!selectedCostContractId) closeEosContract(); return originalLoadContracts(); };
  openCostContract = async function (contractId) {
    const request = ++contractRequest, key = scopeKey(); selectedCostContractId = Number(contractId);
    register.hidden = true;
    detail.innerHTML = '<button type="button" class="btn-ghost" onclick="closeEosContract()">‹ Cost Contracts</button><p role="status">Loading contract…</p>';
    try {
      const responses = await Promise.all([fetch(API + '/cost-contracts/' + encodeURIComponent(contractId)), fetch(API + '/cost-contract-rates?contract_id=' + encodeURIComponent(contractId))]);
      if (responses.some(r => !r.ok)) throw new Error('Could not load contract');
      const [contract, rates] = await Promise.all(responses.map(r => r.json()));
      if (request !== contractRequest || key !== scopeKey() || selectedCostContractId !== Number(contractId)) return;
      if (contract.contractor !== activeContractor) throw new Error('Contract does not belong to the selected contractor');
      costContractRatesData = rates;
      const index = costContractsData.findIndex(c => Number(c.id) === Number(contract.id));
      if (index < 0) costContractsData.push(contract); else costContractsData[index] = contract;
      renderCostContractDetail(contract);
    } catch (e) {
      if (request !== contractRequest || key !== scopeKey()) return;
      detail.innerHTML = '<button type="button" class="btn-ghost" onclick="closeEosContract()">‹ Cost Contracts</button><p role="alert">Contract could not be loaded.</p><button type="button" class="btn-secondary" data-retry>Try again</button>';
      detail.querySelector('[data-retry]').onclick = () => openCostContract(contractId);
    }
  };
  renderCostContractDetail = function (contract) {
    register.hidden = true;
    detail.innerHTML = '<nav class="eos-rate-breadcrumb" aria-label="Contract breadcrumb"><button type="button" onclick="closeEosContract()">Cost Contracts</button><span>›</span><span>' + esc(contract.name) + '</span></nav><div id="eos-contract-workspace"></div>';
    const id = Number(contract.id), editable = !contract.rate_schedule_id;
    const config = {
      key: 'contract:' + scopeKey() + ':' + id, title: contract.name, status: contract.status, rows: costContractRatesData,
      meta: '<span><b>Contractor</b> ' + esc(contract.contractor) + '</span><span><b>Start / end</b> ' + esc(contractDateDisplay(contract.start_date)) + ' – ' + (contract.end_date ? esc(contractDateDisplay(contract.end_date)) : 'No end date') + '</span><span><b>Project</b> ' + esc(contract.project_name) + '</span>' + (contract.client_name ? '<span><b>Client</b> ' + esc(contract.client_name) + '</span>' : '') + (contract.updated_at ? '<span><b>Updated</b> ' + esc(contractDateDisplay(contract.updated_at.slice(0, 10))) + '</span>' : ''),
      notice: contract.rate_schedule_id ? 'Shared source schedule. Rates are read-only here.' : contract.notes || '',
      actions: '<div class="eos-rate-actions"><label>Contract status <select data-contract-status>' + ['Draft', 'Pending Approval', 'Active', 'Ended'].map(status => '<option' + (status === contract.status ? ' selected' : '') + '>' + status + '</option>').join('') + '</select></label>' + (editable ? '<button type="button" class="btn-secondary" onclick="importCostContractSchedule()">Refresh from Rate Library</button>' : '') + '</div>',
      bind: host => { host.querySelector('[data-contract-status]').onchange = event => updateCostContractStatus(event.target.value); },
      fields: row => contractFields.filter(f => row.section === 'Drilling Rates' || !['depth_from', 'depth_to'].includes(f.key)),
      reload: () => openCostContract(id)
    };
    if (editable) {
      config.newRow = section => ({section, name: '', rig_type: 'All', unit: section === 'Drilling Rates' ? 'Per Metre' : section === 'Consumables' ? 'each' : 'hour', status: 'Active', charge: null});
      config.save = (row, payload, create) => send('/cost-contract-rates' + (create ? '' : '/' + row.id), create ? 'POST' : 'PATCH', create ? {...payload, contract_id: id, section: row.section} : payload);
      config.remove = row => send('/cost-contract-rates/' + row.id, 'DELETE');
    }
    render($('eos-contract-workspace'), config);
  };

  // Reusable schedules retain their existing year controls and write endpoints.
  const library = $('rates-legacy');
  const yearControls = $('rate-year-selector').parentElement;
  library.replaceChildren();
  library.innerHTML = '<div class="management-head"><div><h1 class="management-title">Rate Library</h1><p class="management-subtitle">Reusable contractor schedules. Select a year, then browse its rate categories.</p></div><button type="button" class="btn-secondary" data-contracts>Cost Contracts</button></div>';
  library.querySelector('[data-contracts]').onclick = () => drawerNav(document.querySelector('.drawer-nav-item[data-page="cost-contracts"]'));
  yearControls.classList.add('eos-library-controls'); library.append(yearControls);
  const libraryWorkspace = document.createElement('div'); libraryWorkspace.id = 'eos-library-workspace'; library.append(libraryWorkspace);
  let libraryLoading = false, libraryError = '', libraryRequest = 0;
  const originalCopyYear = copyRatesYear;
  copyRatesYear = function () {
    if (activeRateYear) return originalCopyYear();
    const year = $('new-year-input').value.trim();
    if (!/^\d{4}$/.test(year)) { toast('Enter a four-digit schedule year', 'err'); return; }
    buildRateYearSelector([year]);
  };
  function libraryRows() {
    return [...drillingRatesData.map(r => ({...r, source: r, kind: 'drilling', section: 'Drilling Rates', name: r.bit_type, charge: r.rate, unit: 'Per Metre'})),
      ...hourlyRatesData.map(r => ({...r, source: r, kind: 'hourly', section: 'Time Activities', name: r.description || r.code, reference_name: r.code, charge: r.rate})),
      ...consumableRatesData.map(r => ({...r, source: r, kind: 'consumables', section: 'Consumables', name: r.product, category: r.description, charge: r.unit_price}))];
  }
  function renderLibrary() {
    const yearButton = yearControls.querySelector('[onclick="copyRatesYear()"]');
    yearButton.textContent = activeRateYear ? 'Copy year →' : 'Start schedule'; yearButton.disabled = libraryLoading;
    $('sync-contract-rates-btn').disabled = libraryLoading || !activeRateYear;
    $('recalc-db-btn').disabled = libraryLoading || !activeRateYear;
    if (libraryLoading || libraryError) { libraryWorkspace.innerHTML = '<p role="' + (libraryError ? 'alert' : 'status') + '">' + (libraryError || 'Loading rate schedule…') + '</p>'; if (libraryError) { const retry = document.createElement('button'); retry.className = 'btn-secondary'; retry.textContent = 'Try again'; retry.onclick = () => initRatesTab(); libraryWorkspace.append(retry); } return; }
    const year = activeRateYear, contractor = activeContractor;
    render(libraryWorkspace, {
      key: 'library:' + scopeKey() + ':' + year, title: contractor + (year ? ' · ' + year : ''), rows: libraryRows(),
      meta: '<span>Reusable rate schedule</span><span>' + (year ? 'Schedule ' + esc(year) : 'No schedule year recorded') + '</span>',
      actions: year ? '<div class="eos-rate-actions"><button type="button" class="btn-secondary" data-use-library>Use for project contract</button></div>' : '',
      bind: host => { host.querySelector('[data-use-library]')?.addEventListener('click', () => { drawerNav(document.querySelector('.drawer-nav-item[data-page="cost-contracts"]')); createContractFromLibrary(contractor, year); }); },
      notice: 'Library rates can be copied into a project contract. Hourly and daily charges are listed under Time Activities.',
      fields: row => libraryFields[row.kind],
      canAdd: section => !!year && ['Time Activities', 'Drilling Rates', 'Consumables'].includes(section),
      newRow: section => { const kind = section === 'Drilling Rates' ? 'drilling' : section === 'Consumables' ? 'consumables' : 'hourly'; return {section, kind, source: {unit: kind === 'consumables' ? 'each' : 'hour'}}; },
      save: (row, payload, create) => send('/rates/' + row.kind + (create ? '' : '/' + row.id), create ? 'POST' : 'PUT', create ? {...payload, contractor, year} : payload),
      remove: row => send('/rates/' + row.kind + '/' + row.id, 'DELETE'), reload: () => loadRates(year)
    });
  }
  renderDrillingRates = renderHourlyRates = renderConsumableRates = renderLibrary;
  initRatesTab = async function () {
    drawer.close();
    if (setDepcoRigCatalogView('rates')) return loadDepcoRigSchedules('rates');
    const request = ++libraryRequest, key = scopeKey();
    libraryLoading = true; libraryError = ''; activeRateYear = null; drillingRatesData = []; hourlyRatesData = []; consumableRatesData = []; $('rate-year-selector').replaceChildren(); renderLibrary();
    try {
      const response = await fetch(API + '/rates/years?contractor=' + encodeURIComponent(activeContractor));
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (request !== libraryRequest || key !== scopeKey()) return;
      libraryLoading = false;
      if (data.years?.length) buildRateYearSelector(data.years); else renderLibrary();
    } catch (e) { if (request === libraryRequest && key === scopeKey()) { libraryLoading = false; libraryError = 'Rate schedules could not be loaded.'; renderLibrary(); } }
  };
  loadRates = async function (year) {
    const request = ++libraryRequest, key = scopeKey(); libraryLoading = true; libraryError = ''; renderLibrary();
    try {
      const responses = await Promise.all(['drilling', 'hourly', 'consumables'].map(kind => fetch(API + '/rates/' + kind + '?contractor=' + encodeURIComponent(activeContractor) + '&year=' + encodeURIComponent(year))));
      if (responses.some(r => !r.ok)) throw new Error();
      const data = await Promise.all(responses.map(r => r.json()));
      if (request !== libraryRequest || key !== scopeKey()) return;
      [drillingRatesData, hourlyRatesData, consumableRatesData] = data; activeRateYear = year; libraryLoading = false; renderLibrary();
    } catch (e) { if (request === libraryRequest && key === scopeKey()) { libraryLoading = false; libraryError = 'The selected rate schedule could not be loaded.'; renderLibrary(); } }
  };

  // DEPCO rates remain tied to their approved rig across all campaigns.
  const rigSelection = {rates: null, contracts: null};
  const rigFilters = {rates: {search: '', status: ''}, contracts: {search: '', status: ''}};
  renderDepcoRigSchedules = function (view) {
    const host = $('depco-rig-' + view), title = view === 'rates' ? 'Rate Library' : 'Cost Contracts';
    const scope = 'All ' + (depcoRigWorkspace().name || 'workspace') + ' sites, projects and campaigns';
    const schedule = depcoRigSchedulesData.find(s => Number(s.id) === rigSelection[view]);
    if (!schedule) {
      const filters = rigFilters[view];
      host.innerHTML = '<div class="management-head"><div><h1 class="management-title">' + title + '</h1><p class="management-subtitle">DEPCO Drilling · ' + esc(scope) + '</p></div><button type="button" class="btn-secondary" data-refresh>Refresh</button></div>'
        + '<div class="management-tabs">' + ['All', 'Active', 'Pending Approval', 'Draft', 'Ended', 'Needs Review'].map(status => '<button type="button" class="management-tab' + ((filters.status || 'All') === status ? ' active' : '') + '" data-rig-status="' + (status === 'All' ? '' : status) + '">' + status + '</button>').join('') + '</div><div class="management-toolbar"><input type="search" class="management-search" aria-label="Search rig schedules" placeholder="Search by schedule or rig" value="' + esc(filters.search) + '"></div><div class="management-table"><div class="tbl-scroll"><table><thead><tr><th>Schedule name</th><th>Rig</th><th>Status</th><th>Start date</th><th>End date</th><th>Rate lines</th></tr></thead><tbody>'
        + depcoRigSchedulesData.map(s => '<tr data-rig-schedule="' + Number(s.id) + '"><td><button type="button" class="management-link" data-open-rig="' + Number(s.id) + '">' + esc(s.name) + '</button></td><td>' + esc(scheduleRigLabel(s)) + '</td><td>' + (s.pricing_available ? badge(s.status) + '<small class="eos-rate-source-status">Approved rig schedule</small>' : '<span class="eos-rate-review">' + esc(s.status || 'Needs Review') + ' — unavailable for pricing</span>') + '</td><td>' + esc(contractDateDisplay(s.start_date)) + '</td><td>' + esc(s.end_date ? contractDateDisplay(s.end_date) : 'No end date') + '</td><td>' + Number(s.rate_count ?? s.rates?.length ?? 0) + '</td></tr>').join('')
        + '<tr data-rig-empty hidden><td colspan="6" class="contract-empty">No rig schedules match this view.</td></tr></tbody></table></div></div><p class="eos-rate-count" data-rig-count></p>';
      host.querySelector('[data-refresh]').onclick = () => loadDepcoRigSchedules(view);
      host.querySelectorAll('[data-open-rig]').forEach(button => button.onclick = () => { rigSelection[view] = Number(button.dataset.openRig); renderDepcoRigSchedules(view); });
      function filterRigs() {
        let count = 0;
        host.querySelectorAll('[data-rig-schedule]').forEach(row => {
          const record = depcoRigSchedulesData.find(s => Number(s.id) === Number(row.dataset.rigSchedule));
          const matches = (!filters.status || record.status === filters.status) && row.textContent.toLowerCase().includes(filters.search.toLowerCase().trim());
          row.hidden = !matches; if (matches) count++;
        });
        host.querySelector('[data-rig-empty]').hidden = count !== 0;
        host.querySelector('[data-rig-count]').textContent = 'Showing ' + count + ' schedules';
      }
      host.querySelector('input').oninput = event => { filters.search = event.target.value; filterRigs(); };
      host.querySelectorAll('[data-rig-status]').forEach(button => button.onclick = () => { filters.status = button.dataset.rigStatus; host.querySelectorAll('[data-rig-status]').forEach(b => b.classList.toggle('active', b === button)); filterRigs(); });
      filterRigs();
      return;
    }
    host.innerHTML = '<nav class="eos-rate-breadcrumb" aria-label="Schedule breadcrumb"><button type="button" data-back>' + title + '</button><span>›</span><span>' + esc(schedule.name) + '</span></nav><div data-rig-workspace></div>';
    host.querySelector('[data-back]').onclick = () => { rigSelection[view] = null; renderDepcoRigSchedules(view); };
    render(host.querySelector('[data-rig-workspace]'), {
      key: 'rig:' + scopeKey() + ':' + schedule.id, title: schedule.name, status: schedule.status,
      rows: (schedule.rates || []).map((r, i) => ({...r, id: i, charge_summary: rateCharge(r), section: r.section || (r.depth_from != null || r.depth_to != null ? 'Drilling Rates' : 'Time Activities'), name: r.name || r.description})),
      fields: sourceRateFields,
      actions: sourceConditions(sourceDocument(schedule)),
      meta: '<span><b>Rig</b> ' + esc(scheduleRigLabel(schedule)) + '</span><span>' + esc(scope) + '</span><span><b>Start / end</b> ' + esc(contractDateDisplay(schedule.start_date)) + ' – ' + esc(schedule.end_date ? contractDateDisplay(schedule.end_date) : 'No end date') + '</span><span><b>Source reference</b> ' + esc(schedule.source_reference || 'Not recorded') + '</span>',
      notice: schedule.pricing_available ? 'Approved rig schedule. Report dates determine which rates apply. Source rates are read-only.' : 'Source schedule available for review. Confirm the effective dates, rig assignment and applicable rates before using it to price reports.'
    });
  };
})();
