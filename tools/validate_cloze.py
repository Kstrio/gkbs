# -*- coding: utf-8 -*-
import json
import os
import re
from pathlib import Path

ROOT = Path(os.environ.get('GKBS_ROOT', Path(__file__).resolve().parent.parent)).resolve()
SRC = ROOT / 'source-data'


def norm(s):
    s = (s or '').strip().lower()
    return re.sub(r"[\s\u3000，。！？；：、,.!?;:'\"“”‘’（）()《》〈〉「」『』【】\[\]—…·\-_]", '', s)


def check_item_file(name, draft_name):
    data = json.loads((SRC / name).read_text(encoding='utf-8'))
    draft = json.loads((SRC / draft_name).read_text(encoding='utf-8'))
    expected = [it['id'] for u in draft['units'] for it in u['items']]
    keys = list((data.get('items') or {}).keys())
    issues = []
    if set(expected) != set(keys):
        issues.append(('coverage', 'missing=%s extra=%s' % (len(set(expected) - set(keys)), len(set(keys) - set(expected)))))
    qn = 0
    for iid, qs in (data.get('items') or {}).items():
        for q in qs:
            qn += 1
            if (q.get('prompt') or '').count('____') != 1:
                issues.append(('blank_count', iid, q.get('prompt', '')[:80]))
            if not q.get('answer'):
                issues.append(('no_answer', iid))
            if q.get('answer') not in (q.get('accept') or []):
                issues.append(('accept', iid, q.get('answer')))
            if q.get('normalize') not in ('zh', 'chem', 'en'):
                issues.append(('normalize', iid, q.get('normalize')))
            if not q.get('explain'):
                issues.append(('no_explain', iid))
    print(name, 'items', len(keys), 'questions', qn, 'issues', len(issues))
    for x in issues[:20]:
        print('  ', x)


def check_english():
    data = json.loads((SRC / 'english_wordformation.json').read_text(encoding='utf-8'))
    u = data.get('unit') or {}
    items = u.get('items') or []
    issues = []
    qn = 0
    ids = set()
    for it in items:
        if it.get('id') in ids:
            issues.append(('dup_item', it.get('id')))
        ids.add(it.get('id'))
        if not it.get('study') or not it.get('quizzes'):
            issues.append(('empty', it.get('id')))
        for q in it.get('quizzes') or []:
            qn += 1
            if q.get('kind') != 'fixed':
                issues.append(('kind', it.get('id')))
            if (q.get('prompt') or '').count('____') != 1:
                issues.append(('blank_count', it.get('id'), q.get('prompt', '')[:80]))
            if q.get('answer') not in (q.get('accept') or []):
                issues.append(('accept', it.get('id'), q.get('answer')))
            if q.get('normalize') != 'en':
                issues.append(('normalize', it.get('id')))
    print('english_wordformation unit', u.get('id'), 'items', len(items), 'questions', qn, 'issues', len(issues))
    for x in issues[:20]:
        print('  ', x)


def check_memory_cards():
    bank = json.loads((ROOT / 'data' / 'content' / 'bank.json').read_text(encoding='utf-8'))
    subs = {s['id']: s for s in bank['subjects']}
    zh_items = {it['id']: it for u in subs['chinese']['units'] for it in u['items']}
    files = {
        'memory_chinese.json': ('chinese', 'cards'),
        'memory_english.json': ('english', 'cards'),
        'memory_sciences.json': ('subjects', 'subjects'),
    }
    issues = []
    total = 0
    all_ids = set()
    for filename, (key, kind) in files.items():
        data = json.loads((SRC / filename).read_text(encoding='utf-8'))
        if filename == 'memory_sciences.json':
            collections = [(sid, card) for sid, cards in (data.get('subjects') or {}).items() for card in cards]
        else:
            sid = 'chinese' if filename == 'memory_chinese.json' else 'english'
            collections = [(sid, card) for card in (data.get('cards') or [])]
        for sid, card in collections:
            total += 1
            cid = card.get('id') or ''
            if not cid or cid in all_ids:
                issues.append(('duplicate_or_missing_id', filename, cid))
            all_ids.add(cid)
            if (card.get('cue') or '').count('____') != 1:
                issues.append(('blank_count', cid, card.get('cue', '')[:80]))
            if not card.get('answer') or not card.get('contrast') or not card.get('reason'):
                issues.append(('missing_learning_feedback', cid))
            if not (card.get('url') or '').startswith('https://'):
                issues.append(('missing_https_source', cid, card.get('url')))
            if card.get('tier') not in ('primary', 'secondary'):
                issues.append(('bad_tier', cid, card.get('tier')))
            if sid == 'chinese':
                item = zh_items.get(card.get('unitId'))
                if not item:
                    issues.append(('bad_chinese_item', cid, card.get('unitId')))
                elif norm(card.get('answer')) not in norm(''.join(item.get('fullText') or item.get('required') or [])):
                    issues.append(('answer_not_in_poem', cid))
            else:
                subject = subs.get(sid)
                uids = {u['id'] for u in (subject.get('units') if subject else [])}
                if card.get('unitId') not in uids:
                    issues.append(('bad_unit', cid, sid, card.get('unitId')))
            for alias in card.get('accept') or []:
                if not alias:
                    issues.append(('empty_alias', cid))
    print('memory cards', total, 'unique ids', len(all_ids), 'issues', len(issues))
    for x in issues[:30]:
        print('  ', x)


def check_english_phonetics():
    bank = json.loads((ROOT / 'data' / 'content' / 'bank.json').read_text(encoding='utf-8'))
    english = next(s for s in bank['subjects'] if s.get('id') == 'english')
    words = [it for u in english.get('units', []) if u.get('id', '').startswith('enw-u') for it in u.get('items', []) if it.get('word')]
    matched = [it for it in words if it.get('phonetic')]
    bad = [it.get('word') for it in words if not it.get('phoneticDialect')]
    meta = english.get('meta') or {}
    issues = []
    if len(words) != 3744: issues.append(('word_count', len(words)))
    if len(matched) != meta.get('phoneticCount'): issues.append(('phonetic_meta', len(matched), meta.get('phoneticCount')))
    if meta.get('phoneticMissing') != len(words) - len(matched): issues.append(('phonetic_missing_meta', len(words) - len(matched), meta.get('phoneticMissing')))
    if bad: issues.append(('missing_dialect_tag', bad[:10]))
    source_map = json.loads((SRC / 'english_pronunciations.json').read_text(encoding='utf-8-sig'))
    if len(source_map.get('pronunciations') or {}) != source_map.get('coverage'):
        issues.append(('pronunciation_source_coverage', len(source_map.get('pronunciations') or {}), source_map.get('coverage')))
    print('english phonetics', len(matched), '/', len(words), 'missing', len(words)-len(matched), 'issues', len(issues))
    for issue in issues[:20]: print('  ', issue)


def check_english_frequency_groups():
    bank = json.loads((ROOT / 'data' / 'content' / 'bank.json').read_text(encoding='utf-8'))
    english = next(s for s in bank['subjects'] if s.get('id') == 'english')
    main_items = {it['id']: it for u in english.get('units', []) if u.get('id', '').startswith('enw-u') for it in u.get('items', []) if it.get('word')}
    freq_units = english.get('frequencyUnits') or []
    counts = {'ngsl-core': 0, 'ngsl-common': 0, 'ngsl-extended': 0, 'ngsl-outside': 0}
    seen = []
    issues = []
    for unit in freq_units:
        band = unit.get('frequencyGroup')
        ids = unit.get('itemIds') or []
        if band not in counts:
            issues.append(('bad_frequency_group', unit.get('id'), band))
            continue
        if not ids or len(ids) > 60:
            issues.append(('frequency_unit_size', unit.get('id'), len(ids)))
        for iid in ids:
            seen.append(iid)
            item = main_items.get(iid)
            if not item:
                issues.append(('frequency_item_missing', unit.get('id'), iid))
                continue
            rank = item.get('frequencyRank')
            expected = 'ngsl-outside' if rank is None else ('ngsl-core' if rank <= 1000 else 'ngsl-common' if rank <= 2000 else 'ngsl-extended' if rank <= 2809 else None)
            if expected != band:
                issues.append(('frequency_rank_band', iid, rank, expected, band))
            if rank is not None and (not isinstance(rank, int) or rank < 1 or rank > 2809):
                issues.append(('bad_frequency_rank', iid, rank))
            counts[band] += 1
    if len(seen) != len(set(seen)):
        issues.append(('frequency_duplicate_refs', len(seen) - len(set(seen))))
    if set(seen) != set(main_items):
        issues.append(('frequency_coverage', 'missing=%d extra=%d' % (len(set(main_items) - set(seen)), len(set(seen) - set(main_items)))))
    for band, n in counts.items():
        if n != (english.get('frequencyCounts') or {}).get(band):
            issues.append(('frequency_count_meta', band, n, (english.get('frequencyCounts') or {}).get(band)))
    print('english frequency groups', len(freq_units), 'counts', counts, 'issues', len(issues))
    for x in issues[:20]: print('  ', x)


def check_focus_sets():
    bank = json.loads((ROOT / 'data' / 'content' / 'bank.json').read_text(encoding='utf-8'))
    data = json.loads((SRC / 'focus_sets.json').read_text(encoding='utf-8'))
    subjects = {s['id']: s for s in bank['subjects']}
    issues = []
    zh = subjects['chinese']
    poems = {it['id']: it for u in zh['units'] for it in u['items']}
    for group in ('primaryLines', 'secondaryLines'):
        for text_id, lines in ((data.get('subjects', {}).get('chinese', {}).get(group) or {}).items()):
            item = poems.get(text_id)
            if not item:
                issues.append(('focus_missing_poem', text_id))
                continue
            hay = norm(''.join(item.get('fullText') or item.get('required') or []))
            for line in lines:
                if norm(line) not in hay:
                    issues.append(('focus_line_not_in_text', text_id, line))
    for sid in ('english', 'chemistry', 'biology'):
        subject = subjects[sid]
        unit_ids = {u['id'] for u in subject['units']}
        item_ids = {it['id'] for u in subject['units'] for it in u['items']}
        definition = data.get('subjects', {}).get(sid, {})
        for tier in ('primary', 'secondary'):
            pick = definition.get(tier) or {}
            for uid in pick.get('units') or []:
                if uid not in unit_ids: issues.append(('focus_missing_unit', sid, uid))
            for iid in pick.get('items') or []:
                if iid not in item_ids: issues.append(('focus_missing_item', sid, iid))
    for source in data.get('sources') or []:
        if not (source.get('url') or '').startswith(('https://', 'http://')):
            issues.append(('focus_source_missing_http_url', source.get('name'), source.get('url')))
    print('focus sets sources', len(data.get('sources') or []), 'issues', len(issues))
    for x in issues[:20]: print('  ', x)


def check_chinese():
    extra = json.loads((SRC / 'chinese_extra_cloze.json').read_text(encoding='utf-8'))
    raw = json.loads((SRC / 'diuci_poems.json').read_text(encoding='utf-8'))
    by_id = {p['id']: p for p in raw['poems']}
    issues = []
    qn = 0
    for pid, qs in (extra.get('byText') or {}).items():
        p = by_id.get(pid)
        if not p or p.get('stage') != '高中':
            issues.append(('bad_text', pid))
            continue
        hay = norm(''.join(p.get('fullLinesPunct') or []) + ''.join(p.get('linesPunct') or []))
        for q in qs:
            qn += 1
            if (q.get('prompt') or '').count('____') != 1:
                issues.append(('blank_count', pid, q.get('prompt', '')[:80]))
            if norm(q.get('answer')) not in hay:
                issues.append(('answer_not_found', pid, q.get('answer')))
            if q.get('answer') not in (q.get('accept') or []):
                issues.append(('accept', pid, q.get('answer')))
            if len(norm(q.get('answer'))) > 24:
                issues.append(('long_answer', pid, q.get('answer')))
    print('chinese_extra texts', len(extra.get('byText') or {}), 'questions', qn, 'issues', len(issues))
    for x in issues[:20]:
        print('  ', x)


if __name__ == '__main__':
    check_item_file('chemistry_blanks.json', 'chemistry_draft.json')
    check_item_file('biology_blanks.json', 'biology_draft.json')
    check_english()
    check_chinese()
    check_memory_cards()
    check_english_frequency_groups()
    check_english_phonetics()
    check_focus_sets()
