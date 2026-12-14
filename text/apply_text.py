#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 text/站点文案.txt 里的改动写回五个 html。

    python text/apply_text.py          写回
    python text/apply_text.py --dry    只看会改什么，不动文件

只替换文字本身，标签、属性、结构一律不动。
条目数必须和页面上的段数一致——少一条（比如删掉了某个 “## ” 行）就会中止，不会写坏文件。
"""

import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import extract as E  # noqa: E402

BACKUP = os.path.join(HERE, 'backup')


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


def read_values():
    """按出现顺序读出每个 “## ” 条目下面的文字。"""
    lines = open(E.TXT, encoding='utf-8').read().split('\n')
    values = []
    cur = None
    for ln in lines:
        if ln.startswith('## '):
            if cur is not None:
                values.append('\n'.join(cur).strip())
            cur = []
        elif ln.startswith('════') or ln.startswith('────'):
            if cur is not None:
                values.append('\n'.join(cur).strip())
                cur = None
        elif cur is not None:
            cur.append(ln)
    if cur is not None:
        values.append('\n'.join(cur).strip())
    return values


def main():
    dry = '--dry' in sys.argv
    values = read_values()

    plan = []
    total = 0
    for name, label in E.PAGES:
        raw, found = E.units(os.path.join(E.ROOT, name))
        total += len(found)
        plan.append((name, label, raw, found))

    if len(values) != total:
        print('中止：txt 里有 %d 条，页面上有 %d 段。' % (len(values), total))
        print('多半是删掉了某个 “## ” 行，或者从别处粘贴了段落。请恢复后再运行。')
        return 1

    stamp = time.strftime('%Y%m%d-%H%M%S')
    cursor = 0
    changed_total = 0

    for name, label, raw, found in plan:
        edits = []
        for s, e, text, key in found:
            new = values[cursor]
            cursor += 1
            if norm(new) != norm(text):
                edits.append((s, e, text, new, key))

        if not edits:
            print('%-14s %s  无改动' % (name, label))
            continue

        changed_total += len(edits)
        print('%-14s %s  %d 处' % (name, label, len(edits)))
        for s, e, old, new, key in edits[:6]:
            print('    %-22s %s  ->  %s' % (key[:22], old[:26].replace('\n', ' '), new[:26].replace('\n', ' ')))
        if len(edits) > 6:
            print('    …… 另有 %d 处' % (len(edits) - 6))

        if dry:
            continue

        out = raw
        for s, e, old, new, key in sorted(edits, key=lambda c: -c[0]):
            out = out[:s] + new + out[e:]

        os.makedirs(os.path.join(BACKUP, stamp), exist_ok=True)
        backup = os.path.join(BACKUP, stamp, name)
        if not os.path.exists(backup):
            open(backup, 'w', encoding='utf-8', newline='').write(raw)
        open(os.path.join(E.ROOT, name), 'w', encoding='utf-8', newline='').write(out)

    if dry:
        print('\n[dry] 共 %d 处会被改写，未写入任何文件。' % changed_total)
    else:
        if changed_total:
            print('\n共改写 %d 处。原文件已备份到 text/backup/%s/' % (changed_total, stamp))
        else:
            print('\n全部一致，没有需要写的内容。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
