"""Refresh the public ListenBrainz snapshot. Run from the repository root.
No user data inputs. One artist per request because batch results can
misattribute artists shared between multiple source lists.
"""
import json
import time
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from uuid import UUID

ALGORITHM = 'session_based_days_1800_session_300_contribution_3_threshold_10_limit_100_filter_True_skip_30'
URL = 'https://labs.api.listenbrainz.org/similar-artists/json?algorithm=' + ALGORITHM
SEEDS = {
    'Sleep Token':'775ad383-ac2d-479a-af9d-b561442cb749',
    'Bad Omens':'eecada09-acfc-472d-ae55-e9e5a43f12d8',
    'Nirvana':'5b11f4ce-a62d-471e-81fc-a69a8278c7da',
    'Radiohead':'a74b1b7f-71a5-4011-9441-d0b5e4122711',
    'The Beatles':'b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d',
    'Metallica':'65f4f0c5-ef9e-490c-aee3-909e7ae6b2ab',
    'Pink Floyd':'83d91898-7763-47d7-b03b-b92132375c47',
    'Taylor Swift':'20244d07-534f-4eff-b4d4-930878889970',
    'David Bowie':'5441c29d-3602-4898-b1a1-b77fa23b8e50',
    'Kendrick Lamar':'381086ea-f511-4aba-bdf9-71c753dc5077',
    'Miles Davis':'561d854a-6a28-4aa7-8c99-323e6ce46c2a',
    'Daft Punk':'056e4f3e-d505-4dad-8ec1-d04f521cbb56',
    'Red Hot Chili Peppers':'8bfac288-ccc5-448d-9573-c33ea2aa5c30',
    'Linkin Park':'f59c5520-5f46-4d2c-b2c4-822eabf53419',
    'Led Zeppelin':'678d88b2-87b0-403b-b63d-5da7465aecc3',
    'Queen':'0383dadf-2a4e-4d10-a46a-e9e041da8eb3',
}

def lookup(mbid):
    time.sleep(1)
    req = Request(URL + '&artist_mbids=' + str(UUID(mbid)), headers={'User-Agent':'AlbumTracker/1.0 (https://github.com/Augusta-24/AlbumTracker)'})
    with urlopen(req,timeout=12) as response:
        rows = json.load(response)
    return {r['name']:str(UUID(r['artist_mbid'])) for r in sorted(rows,key=lambda x:-x['score'])
            if r['reference_mbid']==mbid and 0<len(r['name'])<=100 and r['score']>0}

def main():
    graph = {}
    more = {}
    for sources in (SEEDS, more):
        for artist, mbid in sources.items():
            try:
                related = lookup(mbid)
            except HTTPError as err:
                if err.code == 429: raise
                print(artist,err)
                continue
            if not related: continue
            print(artist,list(related)[:3],flush=True)
            graph[artist] = list(related)
            if sources is SEEDS:
                more.update([(k,v) for k,v in related.items() if k not in SEEDS][:3])
    if len(graph) < 12: raise RuntimeError('Insufficient coverage')
    Path('similarity.json').write_text(json.dumps(graph,ensure_ascii=False)+'\n',encoding='utf-8')

if __name__=='__main__':
    main()
