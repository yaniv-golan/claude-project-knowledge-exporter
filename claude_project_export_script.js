void (async function exportProject() {
  'use strict';
  const origin = 'https://claude.ai';
  const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
  const validId = new RegExp('^' + uuid + '$', 'i');
  const project = location.pathname.match(new RegExp('^/(?:cowork/)?project/(' + uuid + ')/?$', 'i'))?.[1];
  if (location.origin !== origin || !project) {
    alert('Open your project’s main page at claude.ai/project/<uuid> or claude.ai/cowork/project/<uuid>.');
    return;
  }

  // Match the compact Context header, including a label/count split across siblings.
  // Do not derive the expected total from the API response we are trying to check.
  function visibleContextCount() {
    const counts = new Set();
    const header = /^(?:context|project knowledge)\s*[:·(,]?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*files?\s*\)?\s*(?:add)?$/i;
    function collect(label) {
      const match = label?.trim().match(header);
      if (!match) return;
      const value = Number(match[1].replaceAll(',', ''));
      if (Number.isSafeInteger(value)) counts.add(value);
    }
    function visible(node) {
      return node instanceof HTMLElement && node.getClientRects().length > 0 &&
        getComputedStyle(node).visibility === 'visible' && !node.closest('[aria-hidden="true"]');
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!/^(?:context|project knowledge)/i.test(walker.currentNode.data.trimStart())) continue;
      let node = walker.currentNode.parentElement;
      if (!visible(node)) continue;
      while (node && node !== document.body) {
        const label = node.innerText?.trim();
        if (!label || label.length > 100) break;
        collect(label);
        node = node.parentElement;
      }
    }
    for (const node of document.querySelectorAll('[aria-label]')) {
      const label = node.getAttribute('aria-label');
      if (header.test(label.trim()) && visible(node)) collect(label);
    }
    return counts.size === 1 ? counts.values().next().value : null;
  }
  const panelCount = visibleContextCount();
  const cancel = new AbortController();
  const host = document.createElement('div');
  const shadow = host.attachShadow({mode: 'open'});
  // Shadow styles keep the dialog and its backdrop independent of Claude's resets.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host { all:initial }
    *,*::before,*::after { box-sizing:border-box }
    dialog {
      --paper:#fffefa; --ink:#222823; --muted:#566057; --line:#d4dad0; --well:#eef2eb;
      --accent:#246246; --on-accent:white; --warn:#86470b; --bad:#96392e;
      color-scheme:light; position:fixed; inset:0; margin:auto; width:min(440px,calc(100vw - 32px));
      max-height:calc(100dvh - 32px); overflow:auto; padding:0; color:var(--ink);
      background:var(--paper); border:1px solid var(--line); border-radius:18px;
      box-shadow:0 24px 90px #0006,0 4px 20px #0002; font:15px/1.45 system-ui,sans-serif;
      text-align:start; direction:ltr;
    }
    dialog::backdrop { background:rgba(16,20,17,.62); backdrop-filter:blur(3px) }
    @media(prefers-color-scheme:dark) {
      dialog { color-scheme:dark; --paper:#252925; --ink:#f4f4ec; --muted:#bcc5bb; --line:#4a524a;
        --well:#303830; --accent:#a0d7af; --on-accent:#14291a; --warn:#f1bc7e; --bad:#ffb2a3 }
    }
    main { padding:26px 28px 22px }
    h2 { font-size:23px; letter-spacing:-.035em; line-height:1.2; margin:0 }
    p { margin:8px 0 0; color:var(--muted); overflow-wrap:anywhere }
    form,.meter,.archive { margin-top:22px }
    label { display:block; margin-bottom:6px; font-weight:600 }
    input { width:9ch; padding:8px 10px; font:inherit; color:var(--ink); background:var(--paper);
      border:1px solid var(--line); border-radius:8px }
    .meterline { display:flex; gap:12px; justify-content:space-between; font-variant-numeric:tabular-nums }
    .meterline span:last-child { white-space:nowrap; color:var(--muted) }
    progress { width:100%; height:8px; display:block; margin:10px 0; border:none; border-radius:8px;
      accent-color:var(--accent); overflow:hidden; background:var(--well) }
    progress::-webkit-progress-bar { background:var(--well) }
    progress::-webkit-progress-value { background:var(--accent); border-radius:8px }
    progress::-moz-progress-bar { background:var(--accent) }
    progress:indeterminate { background:repeating-linear-gradient(110deg,var(--well) 0 12px,var(--line) 12px 24px); animation:slide 1s linear infinite }
    progress:indeterminate::-webkit-progress-bar { background:transparent }
    @keyframes slide { to { background-position:51px 0 } }
    @media(prefers-reduced-motion:reduce) { progress { animation:none!important } }
    .filename { color:var(--muted); font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-height:1.45em }
    .archive { background:var(--well); padding:12px 14px; border-radius:9px; overflow-wrap:anywhere }
    .archive small { display:block; color:var(--muted); margin-top:3px }
    details { margin-top:14px; color:var(--warn) }
    summary { cursor:pointer; font-weight:600 }
    ul { max-height:8em; overflow:auto; padding-inline-start:22px; overflow-wrap:anywhere }
    footer { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:10px; padding:16px 28px; border-top:1px solid var(--line) }
    button,a { display:inline-flex; align-items:center; justify-content:center; min-height:42px; padding:8px 16px;
      font:600 14px/1.4 system-ui,sans-serif; border:1px solid var(--line); border-radius:9px;
      background:transparent; color:var(--ink); text-decoration:none; cursor:pointer }
    button:hover,a:hover { filter:brightness(.91); background:var(--well) }
    .primary,.primary:hover { background:var(--accent); border-color:var(--accent); color:var(--on-accent) }
    :focus-visible { outline:3px solid var(--accent); outline-offset:3px }
    [hidden] { display:none!important }
    @media(max-width:380px) { main { padding:20px } footer { padding:14px 20px } }
  `);
  shadow.adoptedStyleSheets = [sheet];
  function element(tag, parent, text) {
    const node = document.createElement(tag);
    parent.append(node);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const panel = element('dialog', shadow);
  const main = element('main', panel);
  const heading = element('h2', main, 'Back up project files');
  heading.id = 'backup-title';
  panel.setAttribute('aria-labelledby', heading.id);
  const status = element('p', main, 'Enter the count shown in Context. The page didn’t provide a clear total.');
  status.setAttribute('role', 'status');
  const form = element('form', main);
  form.id = 'backup-count';
  const label = element('label', form, 'Files in Context');
  const input = element('input', form);
  input.id = 'expected-count';
  label.htmlFor = input.id;
  input.type = 'text';
  input.inputMode = 'numeric';
  input.pattern = '[0-9]+';
  input.required = true;
  input.autofocus = true;

  const meter = element('section', main);
  meter.className = 'meter';
  meter.hidden = true;
  const meterLine = element('div', meter);
  meterLine.className = 'meterline';
  const phase = element('strong', meterLine);
  const tally = element('span', meterLine);
  const progress = element('progress', meter);
  progress.setAttribute('aria-label', 'Backup progress');
  const current = element('div', meter);
  current.className = 'filename';
  const footer = element('footer', panel);
  const close = element('button', footer, 'Cancel');
  const start = element('button', footer, 'Start backup');
  start.className = 'primary';
  start.type = 'submit';
  start.setAttribute('form', form.id);
  document.body.append(host);
  let downloadUrl;
  panel.addEventListener('close', () => {
    cancel.abort();
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    host.remove();
  }, {once:true});
  close.onclick = () => panel.close();

  const expected = panelCount ?? await new Promise(resolve => {
    panel.addEventListener('close', () => resolve(null), {once:true});
    form.onsubmit = event => {
      event.preventDefault();
      const count = Number(input.value);
      if (!Number.isSafeInteger(count)) {
        input.setCustomValidity('Enter a smaller whole number.');
        input.reportValidity();
        return;
      }
      resolve(count);
    };
    input.oninput = () => input.setCustomValidity('');
    panel.showModal();
  });
  if (expected === null) return;
  form.remove();
  start.remove();
  if (!panel.open) panel.showModal();
  close.focus();
  meter.hidden = false;
  heading.textContent = 'Backing up files';
  phase.textContent = 'Finding project';
  function finish(title, message) {
    meter.hidden = true;
    heading.textContent = title;
    status.textContent = message;
    close.textContent = 'Close';
  }
  // All network access goes through this same-origin, read-only operation.
  async function read(path) {
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/api/') || url.username || url.password) {
      throw Error('Unexpected resource location');
    }
    const response = await fetch(url, {
      method: 'GET', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
      referrerPolicy: 'no-referrer', cache: 'no-store', signal: cancel.signal
    });
    if (!response.ok) {
      const error = Error('HTTP ' + response.status);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  async function list(path, key, add) {
    let url = new URL(path, origin);
    const seen = new Set();
    let count = 0;
    let total;
    for (;;) {
      if (seen.has(url.href)) throw Error('Repeated page');
      seen.add(url.href);
      const page = await (await read(url)).json();
      const rows = Array.isArray(page) ? page : page?.[key] ?? page?.documents ?? page?.items ?? page?.data ?? page?.results;
      if (!Array.isArray(rows)) throw Error('Unrecognized inventory format');
      for (const row of rows) add(row);
      count += rows.length;
      if (Array.isArray(page)) return;
      total = page.total_count ?? page.total ?? total;
      const paging = page.pagination ?? page;
      const next = paging.next_url ?? paging.next ?? paging.next_page ?? paging.next_cursor;
      if (next == null || next === '') {
        if (paging.has_more || paging.has_next_page || (total != null && Number(total) !== count)) {
          throw Error('Inventory ended before its declared end');
        }
        return;
      }
      if (!['string','number'].includes(typeof next)) throw Error('Unrecognized continuation');
      const value = String(next);
      if (/^(?:[/?]|https?:)/i.test(value)) {
        url = new URL(value, url);
        if (url.origin !== origin || url.pathname !== path) throw Error('Unexpected next-page location');
      } else {
        url = new URL(path, origin);
        url.searchParams.set(paging.next_cursor != null ? 'cursor' : 'page', value);
      }
    }
  }

  async function findProject() {
    const orgs = [];
    await list('/api/organizations', 'organizations', org => {
      if (validId.test(org?.uuid)) orgs.push(org.uuid);
    });
    for (const org of new Set(orgs)) {
      const path = '/api/organizations/' + org + '/projects/' + project;
      try {
        const info = await (await read(path)).json();
        if ((info.uuid ?? info.id) === project) return {org, path, name: info.name ?? project, info};
      } catch (err) {
        if (![403, 404].includes(err.status)) throw err;
      }
    }
    throw Error('Could not verify which workspace owns this project');
  }

  const enc = new TextEncoder();
  // Flat numbered member directories keep duplicate names and Unicode aliases distinct.
  function leaf(name) {
    const safe = name.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_');
    let short = '';
    let bytes = 0;
    for (const char of safe) {
      bytes += enc.encode(char).length;
      if (bytes > 200) break;
      short += char;
    }
    short = short.replace(/[. ]+$/, '') || 'untitled';
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(short) ? '_' + short : short;
  }

  // ZIP32, stored entries, UTF-8 names. Reject overflow before writing any archive.
  async function zip(entries) {
    const table = Uint32Array.from({length: 256}, (_, n) => {
      for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
      return n;
    });
    const local = [], directory = [];
    let offset = 0, centralSize = 0;
    if (entries.length >= 65535) throw Error('Too many ZIP entries');
    let lastYield = performance.now();
    for (const [path, bytes] of entries) {
      const name = enc.encode(path);
      let crc = 0xffffffff;
      for (let position = 0; position < bytes.length; position += 262144) {
        const end = Math.min(bytes.length, position + 262144);
        for (let i = position; i < end; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
        if (performance.now() - lastYield > 32) {
          await new Promise(resolve => setTimeout(resolve, 0));
          cancel.signal.throwIfAborted();
          lastYield = performance.now();
        }
      }
      const header = new Uint8Array(30);
      const h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x800, true);
      h.setUint16(12, 33, true); // 1980-01-01
      h.setUint32(14, ~crc, true);
      h.setUint32(18, bytes.length, true);
      h.setUint32(22, bytes.length, true);
      h.setUint16(26, name.length, true);
      const central = new Uint8Array(46);
      const c = new DataView(central.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      central.set(header.subarray(4), 6);
      c.setUint32(42, offset, true);
      directory.push(central, name);
      local.push(header, name, bytes);
      offset += header.length + name.length + bytes.length;
      centralSize += central.length + name.length;
      if (offset + centralSize >= 0xffffffff) throw Error('Archive exceeds ZIP32 limit');
    }
    const end = new Uint8Array(22);
    const e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, entries.length, true);
    e.setUint16(10, entries.length, true);
    e.setUint32(12, centralSize, true);
    e.setUint32(16, offset, true);
    return new Blob([...local, ...directory, end], {type: 'application/zip'});
  }

  async function archiveMember(entries, path, bytes) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha256 = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
    entries.push([path, bytes]);
    return {path, bytes: bytes.length, sha256};
  }

  // Cowork returns chat_project_id as a fixed-width base58 rendering of the UUID.
  function scheduledProjectId() {
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let value = BigInt('0x' + project.replaceAll('-', ''));
    let digits = '';
    while (value > 0n) {
      digits = alphabet[Number(value % 58n)] + digits;
      value /= 58n;
    }
    return 'claude_proj_01' + digits.padStart(22, '1');
  }

  async function scheduledTasks(org) {
    const encoded = scheduledProjectId();
    const tasks = [];
    const seen = new Set();
    await list('/api/organizations/' + org + '/cowork/scheduled_tasks', 'tasks', row => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('Unexpected task record');
      const uuid = row.project_uuid, chatId = row.chat_project_id;
      if (uuid !== project && chatId !== encoded) return;
      if ((uuid != null && uuid !== project) || (chatId != null && chatId !== encoded)) {
        throw Error('Inconsistent project identifiers');
      }
      if (typeof row.id !== 'string' || seen.has(row.id)) throw Error('Missing or repeated task identifier');
      seen.add(row.id);
      const ccr = row.job_config?.ccr;
      const messages = (ccr?.events ?? []).map(event => event?.data?.message)
        .filter(message => message?.role === 'user').map(message => message.content);
      const prompts = messages.length ? messages : typeof row.prompt === 'string' ? [row.prompt] : [];
      tasks.push({
        id: row.id, name: row.name ?? ccr?.title ?? null, prompts,
        enabled: row.enabled ?? false, cron_expression: row.cron_expression ?? null,
        timezone: row.timezone ?? row.time_zone ?? (row.cron_expression ? 'UTC' : null), model: ccr?.session_context?.model ?? row.model ?? null,
        next_run_at: row.next_run_at ?? null
      });
    });
    return tasks;
  }

  async function projectSections(org, info, entries, issues) {
    const sections = {};
    async function collect(key, filename, load) {
      try {
        const value = await load();
        if (value === null || value === '' || (key === 'Scheduled tasks' && Array.isArray(value) && !value.length)) {
          sections[key] = {status:'empty'};
          return;
        }
        if (typeof value !== 'string' && !(key === 'Scheduled tasks' && Array.isArray(value))) throw Error('Unrecognized response');
        const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
        const output = await archiveMember(entries, filename, enc.encode(text));
        sections[key] = {status:'included', output};
        if (Array.isArray(value)) sections[key].count = value.length;
      } catch (err) {
        if (cancel.signal.aborted) throw err;
        sections[key] = {status:'unavailable'};
        issues.push(key + ': ' + err.message);
      }
    }
    phase.textContent = 'Reading project settings';
    await collect('Instructions', 'project/instructions.md', () => info.prompt_template);
    await collect('Memory', 'project/memory.md', async () => {
      const memory = await (await read('/api/organizations/' + org + '/memory?project_uuid=' + project)).json();
      if (memory?.project_uuid != null && memory.project_uuid !== project) throw Error('Memory belongs to another project');
      if (!memory || typeof memory !== 'object' || 'conversations_memory' in memory || 'project_memories' in memory) {
        throw Error('Expected a project memory response');
      }
      if (memory.memory !== null && typeof memory.memory !== 'string') throw Error('Unrecognized memory response');
      return memory.memory;
    });
    phase.textContent = 'Reading scheduled tasks';
    await collect('Scheduled tasks', 'project/scheduled-tasks.json', async () => {
      const tasks = await scheduledTasks(org);
      if (tasks.some(task => !task.prompts.length)) issues.push('Scheduled tasks: some task prompts were unavailable');
      return tasks;
    });
    return sections;
  }

  async function fileBytes(row, name, org) {
    const id = row.file_uuid ?? row.uuid ?? row.id;
    if (!validId.test(id)) throw Error('Missing or invalid file UUID');
    // Derive paths from the verified organization and this inventory entry.
    // Never follow arbitrary asset, thumbnail, preview, or redirect URLs.
    const candidates = ['/api/organizations/' + org + '/files/' + id + '/contents'];
    if (/\.pdf$/i.test(name)) candidates.push('/api/' + org + '/files/' + id + '/document_pdf');
    let failure = 'No same-origin download supplied';
    for (const candidate of candidates.filter(x => typeof x === 'string' && x)) {
      try {
        const response = await read(candidate);
        const type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
        const declared = (row.file_type ?? row.mime_type ?? '').toLowerCase();
        if (['application/json','text/html'].includes(type) && declared !== type) throw Error('Unexpected content type');
        if (declared.includes('/') && type && type !== 'application/octet-stream' && type !== declared) throw Error('File type mismatch');
        const bytes = new Uint8Array(await response.arrayBuffer());
        const size = row.file_size ?? row.size_bytes;
        if (size != null && Number(size) !== bytes.length) throw Error('File size mismatch');
        if (!bytes.length && Number(size ?? -1) !== 0) throw Error('Unexpected empty file');
        if (/\.pdf$/i.test(name) && new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-') throw Error('Invalid PDF header');
        return bytes;
      } catch (err) {
        if (cancel.signal.aborted) throw err;
        failure = err.message;
      }
    }
    throw Error(failure);
  }

  try {
    status.textContent = 'Looking up the project in your workspace.';
    const {org, path, name, info} = await findProject();
    status.replaceChildren();
    element('bdi', status, String(name));
    status.append(' · ' + expected + ' expected');
    const records = new Map();
    const issues = [];
    for (const source of ['docs', 'files']) {
      phase.textContent = source === 'docs' ? 'Listing documents' : 'Listing uploads';
      try {
        let returned = 0;
        await list(path + '/' + source, source, row => {
          returned++;
          if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('Invalid item');
          const id = row.file_uuid ?? row.uuid ?? row.id;
          if (row.project_uuid && row.project_uuid !== project) throw Error('Unexpected project ID on item');
          if (typeof id !== 'string' || !id) issues.push('Missing identifier in ' + source);
          const key = typeof id === 'string' && id ? id : Symbol();
          const record = records.get(key) ?? {};
          if (record[source]) {
            issues.push('Repeated identifier in ' + source);
            return;
          }
          record[source] = row;
          records.set(key, record);
        });
        const declared = info[source + '_count'];
        if (declared != null && Number(declared) !== returned) issues.push(source + ': project metadata count differs');
      } catch (err) {
        if (cancel.signal.aborted) throw err;
        issues.push(source + ': ' + err.message);
      }
    }
    if (records.size !== expected) issues.push('Context count and API inventory differ');
    const entries = [];
    const items = [];
    const overview = [];
    for (const [id, record] of records) {
      cancel.signal.throwIfAborted();
      const {docs, files} = record;
      const row = files ?? docs;
      const original = row.file_name ?? row.filename ?? row.name ?? docs?.file_name;
      const label = typeof original === 'string' && original ? original : 'untitled';
      const number = items.length + 1;
      const dir = 'files/' + String(number).padStart(4, '0') + '/';
      const item = {id: typeof id === 'string' ? id : null, name: label, sources: Object.keys(record), outputs: []};
      if (label !== original) issues.push('Missing name for item ' + number);
      items.push(item);
      phase.textContent = 'Preparing files';
      progress.max = records.size;
      progress.value = number - 1;
      tally.textContent = (number - 1) + ' / ' + records.size;
      current.textContent = label;
      current.title = label;
      current.dir = 'auto';
      async function add(bytes, filename, kind) {
        const output = dir + filename;
        item.outputs.push({...await archiveMember(entries, output, bytes), kind});
      }
      if (files) {
        try {
          const bytes = await fileBytes(files, label, org);
          await add(bytes, leaf(label), 'served-file');
        } catch (err) {
          if (cancel.signal.aborted) throw err;
          item.fileError = err.message;
        }
      }
      const content = docs?.content ?? files?.extracted_content ?? files?.content;
      if (docs && (!content && Number(docs.content_length) > 0)) issues.push('Item ' + number + ': declared content is missing');
      if (typeof content === 'string') {
        const textName = /\.(md|markdown|txt|csv|tsv|json|ya?ml|xml|html?|css|js|ts|py|log|ini|toml|sh)$/i.test(label);
        const kind = !files && textName ? 'stored-text' : 'extracted-text';
        await add(enc.encode(content), 'text/' + leaf(label) + (textName ? '' : '.txt'), kind);
        overview.push('# ' + label + '\n\n' + content);
      }
      if (item.fileError || !item.outputs.length || item.outputs.every(x => x.kind === 'extracted-text')) {
        issues.push('Item ' + number + ': ' + (item.fileError || (item.outputs.length ? 'text representation only' : 'missing content')));
      }
    }
    tally.textContent = '';
    current.textContent = '';
    progress.removeAttribute('value');
    const sections = await projectSections(org, info, entries, issues);
    const now = new Date();
    const manifest = {version: 2, project, name, exportedAt: now.toISOString(), sections, expected,
      inventoried: items.length, status: issues.length ? 'partial' : 'count-matched', issues, items};
    entries.push(['manifest.json', enc.encode(JSON.stringify(manifest, null, 2))]);
    const documents = Array.from(records.values(), rec => rec.docs).filter(Boolean);
    entries.push(['documents.json', enc.encode(JSON.stringify(documents, null, 2))]);
    if (overview.length) entries.push(['overview.md', enc.encode(overview.join('\n\n---\n\n'))]);
    phase.textContent = 'Building ZIP';
    await new Promise(resolve => setTimeout(resolve, 0));
    const archive = await zip(entries);
    cancel.signal.throwIfAborted();
    downloadUrl = URL.createObjectURL(archive);
    const link = document.createElement('a');
    link.href = downloadUrl;
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')].join('-');
    link.download = leaf(String(name)) + (issues.length ? ' - Partial Backup - ' : ' - Backup - ') + date + '.zip';
    link.textContent = 'Download ZIP';
    link.className = 'primary';
    footer.append(link);
    const saved = items.filter(item => item.outputs.length > 0).length;
    finish(issues.length ? 'Partial backup ready' : 'Your backup is ready',
      saved + ' of ' + expected + ' expected files included.');
    const archiveInfo = element('div', main);
    archiveInfo.className = 'archive';
    element('strong', archiveInfo, link.download);
    const size = archive.size < 1048576 ? Math.ceil(archive.size / 1024) + ' KB' : (archive.size / 1048576).toFixed(1) + ' MB';
    element('small', archiveInfo, 'ZIP archive · ' + size);
    const included = Object.entries(sections).filter(([,section]) => section.status === 'included')
      .map(([label, section]) => section.count ? label + ' (' + section.count + ')' : label);
    if (included.length) element('small', archiveInfo, included.join(' · '));
    if (issues.length) {
      const details = element('details', main);
      element('summary', details, 'Review ' + issues.length + (issues.length === 1 ? ' issue' : ' issues'));
      const list = element('ul', details);
      for (const issue of issues) {
        const match = /^Item (\d+): (.*)$/.exec(issue);
        const line = element('li', list);
        if (match && items[Number(match[1]) - 1]) {
          element('bdi', line, items[Number(match[1]) - 1].name);
          line.append(' — ' + match[2]);
        } else line.textContent = issue;
      }
    }
    link.focus();
  } catch (err) {
    if (!cancel.signal.aborted) finish('Backup stopped', err.message);
  }
})();
