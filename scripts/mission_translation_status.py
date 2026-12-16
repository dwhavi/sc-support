#!/usr/bin/env python3
"""Count missing Korean translations without making network calls or changing dictionaries."""
import hashlib
import json
from pathlib import Path


def missing(items, titles, descriptions):
    available_titles = {t for m in items for t in [m.get('t'), *(m.get('tv') or [])] if t}
    available_desc = {m.get('desch') or hashlib.sha1(m['desc'].encode()).hexdigest()[:16]
                      for m in items if m.get('desc')}
    return len(available_titles - set(titles)), len(available_desc - set(descriptions))


def main():
    public = Path(__file__).resolve().parents[1] / 'public'
    def read(name, key):
        return json.loads((public / name).read_text(encoding='utf-8'))[key]
    titles, descriptions = missing(read('missions.json', 'items'),
                                   read('missions_titles_ko.json', 'ko'), read('missions_ko.json', 'ko'))
    if titles or descriptions:
        print(f'한글 번역 대기: 제목 {titles}개, 설명 {descriptions}개. 기존 번역 유지, 미번역 문구는 영어 원문 표시.')
    else:
        print('미션 한글 번역: 미번역 없음.')


if __name__ == '__main__':
    main()
