"""Verify the saved ZIP, its manifest, and the payload of every inventoried item."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZipFile, BadZipFile

def verify(path, expected):
    with ZipFile(path) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError(f'CRC failed for {bad!r}')
        names = archive.namelist()
        if len(set(names)) != len(names):
            raise ValueError('Duplicate archive member names')
        m = json.loads(archive.read('manifest.json'))
        if m['version'] not in (1, 2):
            raise ValueError('Unsupported manifest version')
        entries = m['items']
        issues = list(m['issues'])
        if m['expected'] != expected or m['inventoried'] != len(entries) or len(entries) != expected:
            issues.append('Inventory count mismatch')
        used = set()
        def check_member(output, prefix):
            key = output['path']
            if key in used or not key.startswith(prefix):
                raise ValueError(f'Invalid member reference {key!r}')
            used.add(key)
            with archive.open(key) as entry:
                digest = hashlib.sha256()
                for block in iter(lambda: entry.read(1048576), b''):
                    digest.update(block)
            if digest.hexdigest() != output['sha256'] or archive.getinfo(key).file_size != output['bytes']:
                raise ValueError(f'Content mismatch for {key!r}')

        for item in entries:
            if not item['outputs'] or item.get('fileError'):
                issues.append(f"Incomplete item {item['name']!r}")
            for output in item['outputs']:
                check_member(output, 'files/')
        if m['version'] == 2:
            for label, filename in [('Instructions', 'instructions.md'), ('Memory', 'memory.md'),
                                    ('Scheduled tasks', 'scheduled-tasks.json')]:
                section = m['sections'][label]
                if section['status'] == 'included':
                    if section['output']['path'] != 'project/' + filename:
                        raise ValueError(f'Unexpected member for {label}')
                    check_member(section['output'], 'project/')
                elif section['status'] != 'empty':
                    issues.append(f'{label} unavailable')
        if used != {n for n in names if n.startswith(('files/', 'project/'))}:
            raise ValueError('Manifest and archived payloads disagree')
        print(f"{len(entries)} inventory entries, {len(used)} verified payloads")
        print(dict(Counter(o['kind'] for item in entries for o in item['outputs'])))
        if issues or m['status'] != 'count-matched':
            raise ValueError('Partial inventory: ' + '; '.join(issues))
        print('Counts and hashes match. Compare manifest names with the Context panel.')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--expected', type=int, required=True)
    args = parser.parse_args()
    try:
        verify(args.archive, args.expected)
    except (ValueError, KeyError, TypeError, OSError, BadZipFile) as exc:
        sys.exit(str(exc))
