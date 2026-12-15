import { CellType, encodeHashToBase64, type ActionHash, type AppClient, type DnaHash, type Record as HcRecord } from '@holochain/client';
import type { SearchHit, SearchOptions } from '@theweave/api';
import { EntryRecord } from '@holochain-open-dev/utils';
import { get } from 'svelte/store';
import { searchTools, type SearchComment, type SearchTool } from './moss-search';
import { ROLE_NAME, ZOME_NAME, toolAuthors, toolFiles, toolNotes, toolTags, type Info, type Note, type Tool } from './farmhack/farmhack/types';
import type { FarmHackStore } from './stores/farmhack-store';

/**
 * Loads the tools a Moss search runs over and runs it.
 *
 * - All tools, with their relations (tags, authors, files, comment links), come from one
 *   `get_all_tools` call, or from the main view's store when it already loaded them in
 *   this window.
 * - Comments have no list call, so they come from one `get_note` call per comment, in
 *   parallel, only for tools that are not trashed.
 * - The loaded tools are kept for CACHE_MS, so typing a query does not reload everything.
 */

const CACHE_MS = 30_000;

interface Loaded {
  dnaHash: DnaHash;
  tools: SearchTool[];
}

const cache = new WeakMap<AppClient, Promise<Loaded>>();
const cacheTimes = new WeakMap<AppClient, number>();
let mainStore: FarmHackStore | undefined;

/** The main view registers its store so a search in the same window reuses its data. */
export function setMainStore(store: FarmHackStore | undefined) {
  mainStore = store;
}

function call<T>(client: AppClient, fn_name: string, payload: unknown): Promise<T> {
  return client.callZome({ role_name: ROLE_NAME, zome_name: ZOME_NAME, fn_name, payload }) as Promise<T>;
}

/**
 * The action timestamp (µs) of a record, for the 0.7 action shape and the older flat one.
 * Reads the raw action: `EntryRecord.action` has already converted the timestamp to ms.
 */
function timestampOf(record: EntryRecord<any>): number | undefined {
  const action: any = record.record.signed_action.hashed.content;
  const ts = action?.header?.timestamp ?? action?.timestamp;
  return typeof ts === 'number' ? ts : undefined;
}

async function dnaHashOf(client: AppClient): Promise<DnaHash> {
  const appInfo = await client.appInfo();
  const cell = appInfo?.cell_info[ROLE_NAME]?.[0];
  if (!cell || cell.type !== CellType.Provisioned) throw new Error('FarmHack cell not found');
  return cell.value.cell_id[0];
}

async function loadToolInfos(client: AppClient): Promise<Info<Tool>[]> {
  const fromMain = mainStore ? get(mainStore.tools) : [];
  if (fromMain.length) return fromMain;
  const raw = await call<any[]>(client, 'get_all_tools', null);
  return (raw ?? []).map((ti) => ({
    original_hash: ti.original_hash,
    record: new EntryRecord<Tool>(ti.record),
    relations: ti.relations ?? [],
  }));
}

async function loadComment(client: AppClient, hash: ActionHash): Promise<SearchComment | undefined> {
  const known = mainStore ? get(mainStore.notes).get(encodeHashToBase64(hash)) : undefined;
  let record: EntryRecord<Note> | undefined = known?.record;
  if (!record) {
    try {
      const raw = await call<HcRecord | undefined>(client, 'get_note', hash);
      if (raw) record = new EntryRecord<Note>(raw);
    } catch (e) {
      console.warn('Moss search: could not load a comment', e);
    }
  }
  if (!record) return undefined;
  const note = record.entry;
  if (!note || note.trashed) return undefined;
  return { text: String(note.text ?? ''), timestamp: timestampOf(record) };
}

async function toSearchTool(client: AppClient, info: Info<Tool>): Promise<SearchTool> {
  const t = info.record.entry;
  const trashed = !!t.trashed;
  const tags = Array.from(new Set([...(t.tags ?? []), ...toolTags(info)]));
  const files = ['docs', 'manual', 'skills'].flatMap((s) => toolFiles(info, s).map((f) => f.name));
  const comments = trashed
    ? []
    : (await Promise.all(toolNotes(info).map((h) => loadComment(client, h)))).filter(
        (c): c is SearchComment => !!c,
      );
  return {
    hash: info.original_hash,
    title: String(t.title ?? ''),
    description: String(t.description ?? ''),
    tags,
    license: String(t.license ?? ''),
    wiki: String(t.wiki ?? ''),
    wiki2: String(t.wiki2 ?? ''),
    wiki3: String(t.wiki3 ?? ''),
    authors: toolAuthors(info).map((a) => a.name),
    files,
    comments,
    timestamp: timestampOf(info.record),
    trashed,
  };
}

async function load(client: AppClient): Promise<Loaded> {
  const [dnaHash, infos] = await Promise.all([dnaHashOf(client), loadToolInfos(client)]);
  const tools = await Promise.all(infos.map((info) => toSearchTool(client, info)));
  return { dnaHash, tools };
}

/** The loaded tools, from the cache when it is younger than CACHE_MS. */
export function loadTools(client: AppClient): Promise<Loaded> {
  const at = cacheTimes.get(client);
  const cached = cache.get(client);
  if (cached && at !== undefined && Date.now() - at < CACHE_MS) return cached;
  const loading = load(client);
  cache.set(client, loading);
  cacheTimes.set(client, Date.now());
  loading.catch(() => {
    if (cache.get(client) === loading) {
      cache.delete(client);
      cacheTimes.delete(client);
    }
  });
  return loading;
}

export async function loadAndSearchTools(
  client: AppClient,
  query: string,
  options: SearchOptions,
): Promise<SearchHit[]> {
  if (!query.trim()) return [];
  const { dnaHash, tools } = await loadTools(client);
  return searchTools(tools, query, options, dnaHash);
}
