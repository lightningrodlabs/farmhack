import { describe, expect, it } from 'vitest';
import { lastModifiedOf, searchTools, type SearchTool } from './moss-search';

const DNA = new Uint8Array(39).fill(1);
const hashOf = (n: number) => new Uint8Array(39).fill(n);
const OPTS = { limit: 10, maxMatchesPerHit: 5 };

function tool(n: number, over: Partial<SearchTool> = {}): SearchTool {
  return {
    hash: hashOf(n),
    title: `Tool ${n}`,
    description: '',
    tags: [],
    license: '',
    wiki: '',
    wiki2: '',
    wiki3: '',
    authors: [],
    files: [],
    comments: [],
    timestamp: n * 1_000_000,
    trashed: false,
    ...over,
  };
}

describe('searchTools', () => {
  it('returns [] for an empty or blank query', () => {
    const tools = [tool(1, { title: 'Seeder' })];
    expect(searchTools(tools, '', OPTS, DNA)).toEqual([]);
    expect(searchTools(tools, '   ', OPTS, DNA)).toEqual([]);
  });

  it('gives a name-only match no matches', () => {
    const [hit] = searchTools([tool(1, { title: 'Bicycle Seeder' })], 'seeder', OPTS, DNA);
    expect(hit.assetInfo.name).toBe('Bicycle Seeder');
    expect(hit.assetInfo.icon_src).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(hit.wal.hrl[0]).toBe(DNA);
    expect(hit.wal.hrl[1]).toEqual(hashOf(1));
    expect(hit.matches).toBeUndefined();
    expect(hit.matchCount).toBeUndefined();
    expect(hit.lastModified).toBe(1000);
  });

  it('matches every content field, ignoring case, with labels and snippets', () => {
    const t = tool(1, {
      description: 'A steel FRAME for beds.',
      tags: ['frame'],
      license: 'Frame license',
      wiki: 'Weld the frame.',
      wiki2: 'Lift the frame.',
      wiki3: 'Frame welding skills.',
      authors: ['Frame Maker'],
      files: ['frame.pdf'],
      comments: [{ text: 'Nice frame', timestamp: 5_000_000 }],
    });
    const [hit] = searchTools([t], 'frame', { limit: 10, maxMatchesPerHit: 20 }, DNA);
    expect(hit.matches!.map((m) => m.label)).toEqual([
      'Description', 'Tag', 'License', 'Documentation', 'User Manual', 'Skills', 'Author', 'File', 'Comment',
    ]);
    expect(hit.matches![0].snippet).toEqual({ before: 'A steel ', match: 'FRAME', after: ' for beds.' });
    expect(hit.matches![8].timestamp).toBe(5000);
    expect(hit.matches![0].timestamp).toBeUndefined();
    expect(hit.matchCount).toBeUndefined();
  });

  it('puts the newest comment first', () => {
    const t = tool(1, {
      comments: [
        { text: 'old hoe', timestamp: 2_000_000 },
        { text: 'new hoe', timestamp: 9_000_000 },
      ],
    });
    const [hit] = searchTools([t], 'hoe', OPTS, DNA);
    expect(hit.matches!.map((m) => m.snippet.before)).toEqual(['new ', 'old ']);
  });

  it('cuts matches to maxMatchesPerHit and sets matchCount', () => {
    const t = tool(1, { description: 'tine tine tine tine' });
    const [hit] = searchTools([t], 'tine', { limit: 10, maxMatchesPerHit: 2 }, DNA);
    expect(hit.matches).toHaveLength(2);
    expect(hit.matchCount).toBe(4);
  });

  it('leaves matches out when maxMatchesPerHit is 0', () => {
    const [hit] = searchTools([tool(1, { description: 'tine' })], 'tine', { limit: 10, maxMatchesPerHit: 0 }, DNA);
    expect(hit.matches).toBeUndefined();
    expect(hit.matchCount).toBe(1);
  });

  it('leaves trashed tools out', () => {
    const tools = [tool(1, { title: 'Hoe' }), tool(2, { title: 'Hoe', trashed: true })];
    const hits = searchTools(tools, 'hoe', OPTS, DNA);
    expect(hits).toHaveLength(1);
    expect(hits[0].wal.hrl[1]).toEqual(hashOf(1));
  });

  it('sorts by lastModified, most recent first, tools without a time last', () => {
    const tools = [
      tool(1, { title: 'Hoe a', timestamp: undefined }),
      tool(2, { title: 'Hoe b', timestamp: 2_000_000 }),
      tool(3, { title: 'Hoe c', timestamp: 1_000_000, comments: [{ text: 'x', timestamp: 7_000_000 }] }),
      tool(4, { title: 'Hoe d', timestamp: 3_000_000 }),
    ];
    const hits = searchTools(tools, 'hoe', OPTS, DNA);
    expect(hits.map((h) => h.assetInfo.name)).toEqual(['Hoe c', 'Hoe d', 'Hoe b', 'Hoe a']);
    expect(hits[0].lastModified).toBe(7000);
    expect(hits[3].lastModified).toBeUndefined();
  });

  it('cuts to limit after sorting', () => {
    const tools = [1, 2, 3, 4].map((n) => tool(n, { title: `Hoe ${n}` }));
    const hits = searchTools(tools, 'hoe', { limit: 2, maxMatchesPerHit: 5 }, DNA);
    expect(hits.map((h) => h.assetInfo.name)).toEqual(['Hoe 4', 'Hoe 3']);
    expect(searchTools(tools, 'hoe', { limit: 0, maxMatchesPerHit: 5 }, DNA)).toEqual([]);
  });
});

describe('lastModifiedOf', () => {
  it('takes the newest of the tool and its comments, in ms', () => {
    expect(lastModifiedOf(tool(1, { timestamp: 4_000_000, comments: [{ text: '', timestamp: 3_000_000 }] }))).toBe(4000);
    expect(lastModifiedOf(tool(1, { timestamp: undefined }))).toBeUndefined();
    expect(lastModifiedOf(tool(1, { timestamp: 0 }))).toBeUndefined();
  });
});
