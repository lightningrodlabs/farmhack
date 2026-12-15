import type { ActionHash, DnaHash } from '@holochain/client';
import type { SearchHit, SearchMatch, SearchOptions, SearchSnippet } from '@theweave/api';

/**
 * Moss search over the tools of one FarmHack instance, for `AppletServices.searchAssets`
 * and the legacy `search` in `we.ts`.
 *
 * One hit per tool. The title is the hit's name, so a match only in the title gives a hit
 * without `matches`. The description, tags, license, the three documentation sections,
 * author names, attached file names and the comments give one match per place the query
 * occurs.
 */

export const TOOL_ICON_SRC = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`;

export interface SearchComment {
  text: string;
  /** The action timestamp of the comment's latest version, in microseconds. */
  timestamp?: number;
}

export interface SearchTool {
  /** The original action hash of the Tool: the hash in its WAL. */
  hash: ActionHash;
  title: string;
  description: string;
  tags: string[];
  license: string;
  /** Documentation, User Manual and Skills sections (markdown). */
  wiki: string;
  wiki2: string;
  wiki3: string;
  authors: string[];
  files: string[];
  /** Comments that are not trashed. */
  comments: SearchComment[];
  /** The action timestamp of the tool's latest version, in microseconds. */
  timestamp?: number;
  trashed: boolean;
}

const RADIUS = 40;

/** Every place where `needle` (lower case) occurs in `text`, ignoring case. */
function occurrences(text: string, needle: string): SearchSnippet[] {
  if (!text || !needle) return [];
  const lower = text.toLowerCase();
  const out: SearchSnippet[] = [];
  let at = lower.indexOf(needle);
  while (at !== -1) {
    const end = at + needle.length;
    out.push({
      before: text.slice(Math.max(0, at - RADIUS), at),
      match: text.slice(at, end),
      after: text.slice(end, end + RADIUS),
    });
    at = lower.indexOf(needle, end);
  }
  return out;
}

function normalize(query: string): string {
  return query.trim().toLowerCase();
}

/** Milliseconds since the epoch from a Holochain timestamp in microseconds. */
export function msOf(timestamp: number | undefined): number | undefined {
  return typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0
    ? Math.floor(timestamp / 1000)
    : undefined;
}

/** The places in the tool's content, outside its title, where the query occurs. */
function contentMatches(tool: SearchTool, needle: string): SearchMatch[] {
  const matches: SearchMatch[] = [];
  const add = (text: string, label: string, timestamp?: number) => {
    for (const snippet of occurrences(text, needle)) {
      const match: SearchMatch = { snippet, label };
      if (timestamp !== undefined) match.timestamp = timestamp;
      matches.push(match);
    }
  };
  add(tool.description, 'Description');
  for (const tag of tool.tags) add(tag, 'Tag');
  add(tool.license, 'License');
  add(tool.wiki, 'Documentation');
  add(tool.wiki2, 'User Manual');
  add(tool.wiki3, 'Skills');
  for (const author of tool.authors) add(author, 'Author');
  for (const file of tool.files) add(file, 'File');
  const comments = [...tool.comments].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  for (const comment of comments) add(comment.text, 'Comment', msOf(comment.timestamp));
  return matches;
}

/** When the tool last changed: its latest version or its newest comment, in ms. */
export function lastModifiedOf(tool: SearchTool): number | undefined {
  const times = [tool.timestamp, ...tool.comments.map((c) => c.timestamp)]
    .map(msOf)
    .filter((t): t is number => t !== undefined);
  return times.length ? Math.max(...times) : undefined;
}

/**
 * The tools that contain `query`, as Moss search hits: trashed tools left out (the app
 * hides them), most recent first, tools without a time last, at most `options.limit`.
 */
export function searchTools(
  tools: SearchTool[],
  query: string,
  options: SearchOptions,
  dnaHash: DnaHash,
): SearchHit[] {
  const needle = normalize(query);
  if (!needle || options.limit <= 0) return [];

  const found: { hit: SearchHit; order: number }[] = [];
  tools.forEach((tool, order) => {
    if (tool.trashed) return;
    const matches = contentMatches(tool, needle);
    if (!matches.length && !tool.title.toLowerCase().includes(needle)) return;

    const hit: SearchHit = {
      wal: { hrl: [dnaHash, tool.hash] },
      assetInfo: { name: tool.title || 'Tool', icon_src: TOOL_ICON_SRC },
    };
    const lastModified = lastModifiedOf(tool);
    if (lastModified !== undefined) hit.lastModified = lastModified;
    const kept = matches.slice(0, Math.max(0, options.maxMatchesPerHit));
    if (kept.length) hit.matches = kept;
    if (matches.length > kept.length) hit.matchCount = matches.length;
    found.push({ hit, order });
  });

  found.sort((a, b) => {
    const ta = a.hit.lastModified;
    const tb = b.hit.lastModified;
    if (ta === undefined && tb === undefined) return a.order - b.order;
    if (ta === undefined) return 1;
    if (tb === undefined) return -1;
    return tb - ta || a.order - b.order;
  });
  return found.slice(0, options.limit).map((f) => f.hit);
}
