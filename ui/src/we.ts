import type { AppletHash, AppletServices, AssetInfo, RecordInfo, SearchHit, SearchOptions, WAL, WeaveServices } from '@theweave/api';
import { type AppClient, type Record as HcRecord } from '@holochain/client';
import { EntryRecord } from '@holochain-open-dev/utils';
import { ROLE_NAME, ZOME_NAME, type Tool } from './farmhack/farmhack/types';
import { TOOL_ICON_SRC } from './moss-search';
import { loadAndSearchTools } from './moss-search-load';

/** The number of hits the legacy `search` (a Moss without `searchAssets`) returns. */
const LEGACY_SEARCH_LIMIT = 50;

async function toolTitle(appletClient: AppClient, wal: WAL): Promise<string | undefined> {
  try {
    const record = await appletClient.callZome({
      role_name: ROLE_NAME,
      zome_name: ZOME_NAME,
      fn_name: 'get_tool',
      payload: wal.hrl[1],
    }) as HcRecord | undefined;
    if (record) return new EntryRecord<Tool>(record).entry.title;
  } catch (e) {
    console.log("Error fetching tool", e);
  }
  return undefined;
}

export const appletServices: AppletServices = {
    creatables: {},
    getAssetInfo: async (
      appletClient: AppClient,
      wal: WAL,
      recordInfo: RecordInfo
    ): Promise<AssetInfo | undefined> => {
      if (recordInfo) {
        const entryType: string = recordInfo.entryType

        if (entryType == "tool") {
          const name = (await toolTitle(appletClient, wal)) || "Tool";
          return {
            icon_src: TOOL_ICON_SRC,
            name,
          };
        } else {
          throw new Error("unknown entry type:" + entryType)
        }
      } else {
        throw new Error("Null WAL not supported, must supply a recordInfo")
      }
    },
    // An older Moss calls only `search`: give it the WALs of the same hits.
    search: async (
      appletClient: AppClient,
      _appletHash: AppletHash,
      _weaveServices: WeaveServices,
      searchFilter: string
    ): Promise<Array<WAL>> => {
      try {
        const hits = await loadAndSearchTools(appletClient, searchFilter, {
          limit: LEGACY_SEARCH_LIMIT,
          maxMatchesPerHit: 0,
        });
        return hits.map((hit) => hit.wal);
      } catch (e) {
        console.error('search failed', e);
        return [];
      }
    },
    searchAssets: async (
      appletClient: AppClient,
      _appletHash: AppletHash,
      _weaveServices: WeaveServices,
      searchFilter: string,
      options: SearchOptions,
    ): Promise<Array<SearchHit>> => {
      try {
        return await loadAndSearchTools(appletClient, searchFilter, options);
      } catch (e) {
        console.error('searchAssets failed', e);
        return [];
      }
    },
};
