import { CallableCell } from '@holochain-open-dev/tryorama';
import { ActionHash, EntryHash, Record } from '@holochain/client';

export const happPath = () => process.cwd() + '/../workdir/farmhack.happ';

export const appSource = () => ({
  appBundleSource: { type: 'path' as const, value: happPath() },
});

export interface Tool {
  title: string;
  description: string;
  status: string;
  tags: string[];
  pic: EntryHash | null;
  trashed: boolean;
  license: string;
  wiki: string;
  wiki2: string;
  wiki3: string;
  video_url: string | null;
  images: EntryHash[];
}

export function sampleTool(partial: Partial<Tool> = {}): Tool {
  return {
    title: partial.title ?? 'Broadfork',
    description: partial.description ?? 'A two-handled digging fork',
    status: partial.status ?? 'Prototype',
    tags: partial.tags ?? ['tillage'],
    pic: partial.pic ?? null,
    trashed: partial.trashed ?? false,
    license: partial.license ?? 'CC-BY-SA',
    wiki: partial.wiki ?? '',
    wiki2: partial.wiki2 ?? '',
    wiki3: partial.wiki3 ?? '',
    video_url: partial.video_url ?? null,
    images: partial.images ?? [],
  };
}

export interface ProxyAgent {
  nickname: string;
  bio: string;
  location: string;
  pic: EntryHash | null;
}

export function sampleProxyAgent(partial: Partial<ProxyAgent> = {}): ProxyAgent {
  return {
    nickname: partial.nickname ?? 'Farmer Giles',
    bio: partial.bio ?? 'Grows things',
    location: partial.location ?? 'Ham',
    pic: partial.pic ?? null,
  };
}

export const createTool = (cell: CallableCell, tool = sampleTool()): Promise<Record> =>
  cell.callZome({ zome_name: 'farmhack', fn_name: 'create_tool', payload: tool });

export const getTool = (cell: CallableCell, hash: ActionHash): Promise<Record | null> =>
  cell.callZome({ zome_name: 'farmhack', fn_name: 'get_tool', payload: hash });

export const getAllTools = (cell: CallableCell): Promise<any[]> =>
  cell.callZome({ zome_name: 'farmhack', fn_name: 'get_all_tools', payload: null });
