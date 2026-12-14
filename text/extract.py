#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
抽取站点上的全部显示文字，输出一份可编辑的纯文本。

    python text/extract.py

生成 text/站点文案.txt。改文字之后运行 text/apply_text.py 回填到五个 html。
"""

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TXT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '站点文案.txt')

PAGES = [
    ('index.html',    '远观'),
    ('anatomy.html',  '剖面'),
    ('gravity.html',  '坠落'),
    ('evidence.html', '看见'),
    ('frontier.html', '未知'),
]

# 这些标签的内部不是给人读的正文，整块跳过
SKIP_BLOCK = ('script', 'style', 'svg', 'noscript')
VOID = ('area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
        'link', 'meta', 'param', 'source', 'track', 'wbr')

TOKEN = re.compile(
    r'<!--[\s\S]*?-->'
    r'|<(script|style|svg|noscript)\b[^>]*>[\s\S]*?</\1\s*>'
    r'|</?[a-zA-Z][^>]*>',
    re.I,
)


def selector(tag, attrs_text):
    cls = re.search(r'class="([^"]*)"', attrs_text or '')
    if cls:
        first = cls.group(1).split()[0]
        if first:
            return tag + '.' + first
    return tag


def scan(raw):
    """按文档顺序返回 [(start, end, text, key)]，只保留有实际内容的文字。"""
    out = []
    stack = []
    pos = 0
    for m in TOKEN.finditer(raw):
        text = raw[pos:m.start()]
        if text.strip() and stack:
            out.append((pos, m.start(), text, stack_key(stack)))
        pos = m.end()

        tok = m.group(0)
        if m.group(1) or tok.startswith('<!--'):
            continue
        if tok.startswith('</'):
            tag = re.match(r'</([a-zA-Z][\w:-]*)', tok).group(1).lower()
            for i in range(len(stack) - 1, -1, -1):
                if stack[i][0] == tag:
                    del stack[i:]
                    break
        elif tok.startswith('<'):
            body = tok[1:-1]
            if body.startswith('!'):
                continue
            tag = re.match(r'([a-zA-Z][\w:-]*)', body)
            if not tag:
                continue
            tag = tag.group(1).lower()
            if tag in VOID or body.rstrip().endswith('/'):
                continue
            stack.append((tag, body[len(tag):]))

    text = raw[pos:]
    if text.strip() and stack:
        out.append((pos, len(raw), text, stack_key(stack)))
    return out


def stack_key(stack):
    self_tag, self_attrs = stack[-1]
    sel = selector(self_tag, self_attrs)
    for tag, attrs in reversed(stack[:-1]):
        if tag in ('body', 'main', 'html'):
            continue
        ps = selector(tag, attrs)
        if '.' in ps:
            return ps + ' › ' + sel
    return sel


def units(path):
    raw = open(path, encoding='utf-8', newline='').read()
    start = raw.lower().index('<body')
    head = raw[:start]
    body = raw[start:]

    found = []
    # 浏览器标签页标题单独收一条
    t = re.search(r'<title>([\s\S]*?)</title>', head, re.I)
    if t:
        found.append((t.start(1), t.end(1), t.group(1), 'title'))
    for s, e, text, key in scan(body):
        found.append((start + s, start + e, text, key))
    return raw, found


def main():
    lines = []
    lines.append('════════════════════════════════════════════════════════════════')
    lines.append('  事件视界 · 站点文案')
    lines.append('════════════════════════════════════════════════════════════════')
    lines.append('')
    lines.append('  这个文件是五个 html 里所有页面文字的副本，供改写用。')
    lines.append('')
    lines.append('  · 每个 “## 编号” 行下面，直到下一个 “## ” 之前，就是页面上的一段文字。')
    lines.append('  · 只改文字。不要删掉 “## ” 行，也不要删掉整个条目——编号是用来')
    lines.append('    和页面位置对应的，删了就对不上了。')
    lines.append('  · 想删掉某段字，把内容清空即可（那一行文字会从页面上消失）。')
    lines.append('  · 改完保存，运行： python text/apply_text.py')
    lines.append('  · 想重新抽取一份最新的，运行： python text/extract.py（会覆盖本文件）')
    lines.append('')
    lines.append('  三个要知道的地方：')
    lines.append('  · 站名、导航、声音提示条在五个页面里各有一份，所以改一次名字要改五处。')
    lines.append('  · 每页条目的 “## 001  title” 是浏览器标签页上的标题，不是正文。')
    lines.append('  · 干涉台的“基线 / 可分辨 / 基线数”读数和按钮下的提示由脚本实时写入，')
    lines.append('    改这几条不会生效；想改它们要动 assets/main.js 里的对应句子。')
    lines.append('')
    lines.append('  未包含：<meta name="description">、图片替代文字、音频相关参数。')
    lines.append('')

    total = 0
    for name, label in PAGES:
        path = os.path.join(ROOT, name)
        raw, found = units(path)
        lines.append('')
        lines.append('════════════════════════════════════════════════════════════════')
        lines.append('  %s  ·  %s   （%d 段）' % (name, label, len(found)))
        lines.append('════════════════════════════════════════════════════════════════')
        lines.append('')
        for s, e, text, key in found:
            total += 1
            lines.append('## %03d  %s' % (total, key))
            lines.append(text.strip())
            lines.append('')

    open(TXT, 'w', encoding='utf-8').write('\n'.join(lines).rstrip() + '\n')
    print('written %s' % TXT)
    print('units: %d' % total)


if __name__ == '__main__':
    main()
