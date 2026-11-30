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

  // The user supplies an independent inventory count from the Context panel.
  const input = prompt('How many files does the Context panel show? Enter its count, or Cancel.');
  if (input === null) return;
  if (!/^\d+$/.test(input.trim()) || !Number.isSafeInteger(Number(input))) {
    alert('Expected a whole number. Run the exporter again to retry.');
    return;
  }
  const expected = Number(input);
  const panel = document.createElement('dialog');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const close = document.createElement('button');
  close.textContent = 'Close';
  panel.append(status, close);
  document.body.append(panel);
  panel.showModal();
  const cancel = new AbortController();
  let downloadUrl;
  panel.addEventListener('close', () => {
    cancel.abort();
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    panel.remove();
  }, {once: true});
  close.onclick = () => panel.close();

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
      const next = page.next_url ?? page.next ?? page.next_page ?? page.next_cursor;
      if (next == null || next === '') {
        if (page.has_more || page.has_next_page || (total != null && Number(total) !== count)) {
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
        url.searchParams.set(page.next_cursor != null ? 'cursor' : 'page', value);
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
  function zip(entries) {
    const table = Uint32Array.from({length: 256}, (_, n) => {
      for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
      return n;
    });
    const local = [], directory = [];
    let offset = 0, centralSize = 0;
    if (entries.length >= 65535) throw Error('Too many ZIP entries');
    for (const [path, bytes] of entries) {
      const name = enc.encode(path);
      let crc = 0xffffffff;
      for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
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
    status.textContent = 'Reading project inventory…';
    const {org, path, name, info} = await findProject();
    const records = new Map();
    const issues = [];
    for (const source of ['docs', 'files']) {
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
      status.textContent = 'Preparing ' + number + ' of ' + records.size + '…';
      async function add(bytes, filename, kind) {
        const output = dir + filename;
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        const sha256 = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
        entries.push([output, bytes]);
        item.outputs.push({path: output, kind, bytes: bytes.length, sha256});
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
    const manifest = {version: 1, project, name, exportedAt: new Date().toISOString(), expected,
      inventoried: items.length, status: issues.length ? 'partial' : 'count-matched', issues, items};
    entries.push(['manifest.json', enc.encode(JSON.stringify(manifest, null, 2))]);
    const documents = Array.from(records.values(), rec => rec.docs).filter(Boolean);
    entries.push(['documents.json', enc.encode(JSON.stringify(documents, null, 2))]);
    if (overview.length) entries.push(['overview.md', enc.encode(overview.join('\n\n---\n\n'))]);
    const archive = zip(entries);
    cancel.signal.throwIfAborted();
    downloadUrl = URL.createObjectURL(archive);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = leaf(String(name)) + '-' + manifest.status + '.zip';
    link.textContent = 'Download ZIP';
    panel.insertBefore(link, close);
    status.textContent = (issues.length ? 'Partial archive' : 'Archive ready') + ' · ' +
      items.length + ' inventoried / ' + expected + ' expected. ' +
      (issues.length ? issues.length + ' issues listed in manifest.json. ' : '') +
      'Save the ZIP, then verify the downloaded copy.';
  } catch (err) {
    if (!cancel.signal.aborted) status.textContent = 'Export stopped: ' + err.message;
  }
})();
