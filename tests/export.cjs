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
  const capture = scenario === 'normal' && prefix === '/cowork/project/';
  let resume;
  const gate = new Promise(resolve => {resume = resolve;});
  if (capture) await page.emulateMedia({colorScheme:'dark'});
  if (scenario === 'missing') await page.setViewportSize({width:360,height:640});
  async function snapshot(state) {
    const dir = process.env.EXPORT_UI_SCREENSHOTS;
    if (!dir) return;
    await fs.mkdir(dir,{recursive:true});
    await page.screenshot({path:path.join(dir,state + '.png')});
  }
  const manual = scenario === 'cancel' || scenario === 'ambiguous';
  const row = number => '<div><span>Context</span><span>' + number + ' files</span><button>Add</button></div>';
  let context = row(scenario === 'count' ? 58 : 57);
  if (scenario === 'cancel') context = '<p>There are 99 files in another project.</p>';
  if (scenario === 'ambiguous') context += row(91);
  if (scenario === 'unknown') context = '<button aria-label="Context, 57 files">Open</button>';
  context += '<div hidden>' + row(99) + '</div>';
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
    if (p === projectPath) return route.fulfill({contentType:'text/html',body:'<title>Project</title><style>*{margin:0;padding:0;border:0}dialog{inset:0 auto auto 0}body{font:16px system-ui;color:#d6d4cf;background:#292925;padding:32px}h1{margin:40px 0}p{margin:12px 0}</style><main><p>Projects</p><h1>Sample workspace</h1>' + context + '<button>View files</button></main>'});
    requests.push(p + url.search);
    if (p === '/api/organizations') return json([{uuid:wrong},{uuid:org}]);
    if (p === '/api/organizations/' + wrong + '/projects/' + project) return route.fulfill({status:404});
    if (p === base) return json({uuid:project,name:'בדיקה', docs_count:55, files_count:2,
      prompt_template:scenario === 'empty-settings' ? null : 'Keep instructions verbatim.\n'});
    if (p === '/api/organizations/' + org + '/memory' && url.searchParams.get('project_uuid') === project) {
      if (scenario === 'unavailable-settings') return json({project_uuid:wrong,memory:'UNRELATED-CANARY'});
      return json({memory:scenario === 'empty-settings' ? null : 'Project memory.\n'});
    }
    if (p === '/api/organizations/' + org + '/cowork/scheduled_tasks') {
      if (scenario === 'unavailable-settings') return route.fulfill({status:403});
      const foreign = {id:'other-task',name:'UNRELATED-CANARY',project_uuid:wrong};
      if (scenario === 'empty-settings') return json({data:[foreign]});
      if (!url.search) return json({data:[foreign],has_more:true,next_cursor:'two'});
      assert.equal(url.searchParams.get('cursor'),'two');
      return json({data:[{id:'example-task',name:'Weekly digest',enabled:true,cron_expression:'0 8 * * 1',
        chat_project_id:'claude_proj_01NDUk2WyhfY82Uf8Lz8N3MR', job_config:{ccr:{
          events:[{data:{message:{role:'user',content:'Summarize the week.'}}}],
          session_context:{model:'example-model',mcp_config:{private:'UNRELATED-CANARY'}}
        }}}]});
    }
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
      if (capture || scenario === 'cancel-running') await gate;
      if (scenario === 'missing') return route.fulfill({status:403});
      return route.fulfill({body:binary,contentType:'application/octet-stream'});
    }
    if (p === '/api/organizations/' + org + '/files/' + id(60) + '/contents') return route.fulfill({status:404});
    if (p === '/api/' + org + '/files/' + id(60) + '/document_pdf') return route.fulfill({body:pdf,contentType:'application/pdf'});
    unexpected.push(p);
    return route.abort();
  });
  await page.goto(origin + projectPath);

  // A clicked javascript: link exercises the exact URL carried by the installer's bookmark.
  await page.evaluate(href => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = 'Run test bookmark';
    document.body.append(a);
  }, bookmark);
  await page.getByText('Run test bookmark').click();
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.evaluate(d => d.matches(':modal')),true);
  if (scenario === 'ambiguous') await snapshot('fallback');
  if (scenario === 'cancel') {
    await dialog.getByRole('button',{name:'Cancel'}).click();
    await page.locator('dialog').waitFor({state:'detached'});
    assert.equal(requests.length,0);
    assert.equal(await page.locator('dialog').count(),0);
  } else {
    if (manual) {
      assert.equal(requests.length,0);
      await dialog.getByLabel('Files in Context').fill('57');
      await dialog.getByRole('button',{name:'Start backup'}).click();
    } else {
      assert.equal(await dialog.getByLabel('Files in Context').count(),0);
    }
    if (capture || scenario === 'cancel-running') {
      await dialog.getByText('data.bin',{exact:true}).waitFor();
      const bar = dialog.getByRole('progressbar');
      assert.equal(await bar.evaluate(b => b.value),56);
      assert.equal(await bar.evaluate(b => b.max),57);
      const bounds = await dialog.boundingBox();
      const viewport = page.viewportSize();
      assert.ok(Math.abs(bounds.x * 2 + bounds.width - viewport.width) <= 2);
      assert.ok(Math.abs(bounds.y * 2 + bounds.height - viewport.height) <= 2);
      assert.ok(await dialog.evaluate(d => !['transparent','rgba(0, 0, 0, 0)'].includes(getComputedStyle(d,'::backdrop').backgroundColor)));
      if (capture) await snapshot('progress-dark');
      if (scenario === 'cancel-running') {
        await page.keyboard.press('Escape');
        await page.locator('dialog').waitFor({state:'detached'});
        resume();
        await page.getByRole('button',{name:'View files'}).click();
        await page.close();
        console.log('pass:',prefix,scenario);
        return;
      }
      resume();
    }
    const link = dialog.getByRole('link',{name:'Download ZIP'});
    await link.waitFor();
    const closeBox = await dialog.getByRole('button',{name:'Close'}).boundingBox();
    const linkBox = await link.boundingBox();
    assert.ok(linkBox.x >= closeBox.x + closeBox.width + 6 || linkBox.y >= closeBox.y + closeBox.height + 6);
    if (capture) await snapshot('ready-dark');
    if (scenario === 'missing') {
      await dialog.getByText('Partial backup ready').waitFor();
      await dialog.locator('summary').click();
      assert.ok(await dialog.locator('li').count() >= 2);
      await snapshot('partial-mobile');
    }
    const download = page.waitForEvent('download');
    await link.click({timeout:15000});
    const zip = path.join(temp,scenario + '.zip');
    const savedDownload = await download;
    await savedDownload.saveAs(zip);
    const full = ['normal','ambiguous','empty-settings'].includes(scenario);
    assert.match(savedDownload.suggestedFilename(),full ? /^בדיקה - Backup - \d{4}-\d{2}-\d{2}\.zip$/ : /^בדיקה - Partial Backup - \d{4}-\d{2}-\d{2}\.zip$/);
    assert.ok(!(await fs.readFile(zip)).includes(Buffer.from('UNRELATED-CANARY')));
    const m = JSON.parse(execFileSync('unzip',['-p',zip,'manifest.json']));
    assert.equal(m.status,full ? 'count-matched' : 'partial');
    const member = name => execFileSync('unzip',['-p',zip,'project/' + name],{encoding:'utf8'});
    if (scenario === 'empty-settings') {
      assert.ok(Object.values(m.sections).every(section => section.status === 'empty'));
    } else {
      assert.equal(member('instructions.md'),'Keep instructions verbatim.\n');
      if (scenario === 'unavailable-settings') {
        assert.equal(m.sections.Memory.status,'unavailable');
        assert.equal(m.sections['Scheduled tasks'].status,'unavailable');
      } else {
        assert.equal(member('memory.md'),'Project memory.\n');
        const tasks = JSON.parse(member('scheduled-tasks.json'));
        assert.equal(tasks.length,1);
        assert.equal(tasks[0].name,'Weekly digest');
        assert.deepEqual(tasks[0].prompts,['Summarize the week.']);
        assert.equal(tasks[0].cron_expression,'0 8 * * 1');
      }
    }
    const verify = () => execFileSync('python3',[path.join(root,'tools','verify.py'),zip,'--expected','57'],{stdio:'pipe'});
    await dialog.getByRole('button',{name:'Close'}).click();
    await page.locator('dialog').waitFor({state:'detached'});
    await page.getByRole('button',{name:'View files'}).click();
    if (full) {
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
    for (const scenario of ['normal','missing','count','unknown','loop','foreign','cancel','cancel-running','ambiguous','empty-settings','unavailable-settings']) await run(browser,bookmark,temp,scenario);
  } finally {
    await browser.close();
    await fs.rm(temp,{recursive:true,force:true});
  }
})().catch(e => {console.error(e); process.exitCode=1;});
