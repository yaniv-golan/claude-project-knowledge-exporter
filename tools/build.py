"""Build the offline installer with the exact standalone script as its payload."""
from html import escape
from pathlib import Path
from urllib.parse import quote
import sys

root = Path(__file__).resolve().parents[1]
source = (root / 'claude_project_export_script.js').read_text()
href = 'javascript:' + quote(source, safe='')
html = f'''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude Project Knowledge Exporter</title>
<style>body{{max-width:42rem;margin:10vh auto;padding:0 1rem;font:18px/1.55 system-ui;color:#232722}}
a{{display:inline-block;padding:.5rem 1rem;background:#24543a;color:white;border-radius:.4rem}}
button,textarea{{font:inherit}}textarea{{width:100%;height:5rem}}h1{{line-height:1.15}}</style>
<h1>Claude Project Knowledge Exporter</h1>
<p>Drag this link to the bookmarks bar. If upgrading, replace the previous bookmark.</p>
<a id="export" href="{escape(href, quote=True)}">Back up Claude project</a>
<p>Open your project on claude.ai and click the bookmark. The backup starts using the file count shown in Context. If the count is unclear, enter it when prompted.
When the archive is ready, choose <b>Download ZIP</b>.</p>
<details><summary>Copy the bookmark address manually</summary><p>Create a bookmark and use this entire address as its URL.</p>
<textarea readonly aria-label="Bookmark address"></textarea></details>
<script>document.querySelector('textarea').value = document.querySelector('#export').getAttribute('href');</script>
</html>
'''
page = root / 'index.html'
if '--check' in sys.argv:
    if html != page.read_text():
        raise SystemExit('Rebuild index.html with python3 tools/build.py')
else:
    page.write_text(html)
