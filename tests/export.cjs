// Run with Playwright installed (or set PLAYWRIGHT_PATH to a local installation).
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const id = i => 'abcdef01-1234-4432-9922-' + String(i).padStart(12,'0');
const project = id(80), org = id(81), wrong = id(82);
const base = '/api/organizations/' + org + '/projects/' + project;
const origin = 'https://claude.ai';
const docs = Array.from({length:55}, (_,i) => ({
  uuid:id(i), file_name:['שלום.md','ספר.md','שלום.md','../../escape.md','plain.txt'][i] || 'note-' + i + '.md',
  content:i === 4 ? '' : 'שלם\r\nUnmodified source text.\n', created_at:'2026-10-01'
}));
const pdf = Buffer.from('%PDF-1.7\nfixture\n%%EOF\n');
const binary = Buffer.from([0, 12, 245, 128, 0]);
const files = [
  {file_uuid:id(60), file_name:'manual.pdf', size_bytes:pdf.length},
  {file_uuid:id(61), file_name:'data.bin', size_bytes:binary.length}
];

async function run(browser, bookmark, temp, scenario, prefix = '/project/') {
  const projectPath = prefix + project;
  const page = await browser.newPage({acceptDownloads:true});
  const requests = [];
  const unexpected = [];
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.text().includes('Unmodified source')) errors.push('document logged'); });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const json = data => route.fulfill({json:data});
    if (url.origin !== origin || req.method() !== 'GET') {
      unexpected.push(req.url());
      return route.abort();
    }
    if (p === projectPath) return route.fulfill({contentType:'text/html',body:'<title>Test</title>'});
    requests.push(p + url.search);
    if (p === '/api/organizations') return json([{uuid:wrong},{uuid:org}]);
    if (p === '/api/organizations/' + wrong + '/projects/' + project) return route.fulfill({status:404});
    if (p === base) return json({uuid:project,name:'בדיקה', docs_count:55, files_count:2});
    if (p === base + '/docs') {
      if (scenario === 'unknown') return json({mystery:docs});
      if (scenario === 'loop') return json({docs:[], next_page:'again'});
      if (scenario === 'foreign') return json({docs:[],next:'https://example.org/page'});
      if (url.search === '?page=two') return json({docs:docs.slice(25),has_more:false});
      return json({docs:docs.slice(0,25),has_more:true,next_page:'two'});
    }
    if (p === base + '/files') {
      if (scenario === 'missing') return json([{...files[0],size_bytes:999}, {...files[1], extracted_content:'fallback'}]);
      return json(files);
    }
    if (p === '/api/organizations/' + org + '/files/' + id(61) + '/contents') {
      if (scenario === 'missing') return route.fulfill({status:403});
      return route.fulfill({body:binary,contentType:'application/octet-stream'});
    }
    if (p === '/api/organizations/' + org + '/files/' + id(60) + '/contents') return route.fulfill({status:404});
    if (p === '/api/' + org + '/files/' + id(60) + '/document_pdf') return route.fulfill({body:pdf,contentType:'application/pdf'});
    unexpected.push(p);
    return route.abort();
  });
  await page.goto(origin + projectPath);
  page.on('dialog', dialog => scenario === 'cancel' ? dialog.dismiss() : dialog.accept(scenario === 'count' ? '58' : '57'));
  // A clicked javascript: link exercises the exact URL carried by the installer's bookmark.
  await page.evaluate(href => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = 'Run test bookmark';
    document.body.append(a);
  }, bookmark);
  await page.getByText('Run test bookmark').click();
  if (scenario === 'cancel') {
    assert.equal(requests.length,0);
    assert.equal(await page.locator('dialog').count(),0);
  } else {
    const link = page.getByRole('link',{name:'Download ZIP'});
    const download = page.waitForEvent('download');
    await link.click({timeout:15000});
    const zip = path.join(temp,scenario + '.zip');
    await (await download).saveAs(zip);
    const m = JSON.parse(execFileSync('unzip',['-p',zip,'manifest.json']));
    assert.equal(m.status,scenario === 'normal' ? 'count-matched' : 'partial');
    const verify = () => execFileSync('python3',[path.join(root,'tools','verify.py'),zip,'--expected','57'],{stdio:'pipe'});
    if (scenario === 'normal') {
      verify();
      assert.equal(m.items.length,57);
      assert.equal(m.items[0].name,docs[0].file_name);
      assert.equal(m.items[1].name,docs[1].file_name);
      assert.notEqual(m.items[0].outputs[0].path,m.items[2].outputs[0].path);
      assert.ok(!m.items[3].outputs[0].path.split('/').includes('..'));
      const raw = JSON.parse(execFileSync('unzip',['-p',zip,'documents.json']));
      assert.deepEqual(raw,docs);
      const digest = body => createHash('sha256').update(body).digest('hex');
      for (const [i,item] of m.items.entries()) {
        assert.equal(item.outputs[0].sha256,digest(i===55 ? pdf : i===56 ? binary : docs[i].content));
      }
      assert.equal(requests.filter(url => url === base + '/docs?page=two').length,1);
    } else {
      assert.throws(verify);
      if (scenario === 'missing') {
        assert.equal(m.items[55].outputs.length,0);
        assert.equal(m.items[56].outputs[0].kind,'extracted-text');
      }
    }
  }
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('pass:',prefix,scenario);
}

(async () => {
  execFileSync('python3',[path.join(root,'tools/build.py'),'--check']);
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN, headless:true});
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'export-test-'));
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    const bookmark = await page.locator('#export').getAttribute('href');
    assert.equal(decodeURIComponent(bookmark.slice('javascript:'.length)),await fs.readFile(path.join(root,'claude_project_export_script.js'),'utf8'));
    await page.close();
    await run(browser,bookmark,temp,'normal','/cowork/project/');
    for (const scenario of ['normal','missing','count','unknown','loop','foreign','cancel']) await run(browser,bookmark,temp,scenario);
  } finally {
    await browser.close();
    await fs.rm(temp,{recursive:true,force:true});
  }
})().catch(e => {console.error(e); process.exitCode=1;});
