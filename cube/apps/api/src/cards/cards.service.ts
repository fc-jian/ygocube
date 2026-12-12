import { Injectable } from '@nestjs/common';
import {
  CARD_ATTRIBUTES, CARD_LINK_DIRECTIONS, CARD_RACES, CARD_SUBTYPES, cardQueryTokens, parseCardSubtypeExpression,
  type CardSearchFilters, type CardSearchPage, type CardSearchParams, type CardSearchRange, type CardSearchSort, type CardSubtypeExpression, type DraftCopyKeys,
} from '@ygocube/shared';
import { createHash } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../db';
import { config } from '../config';
import type { CardPickStat } from './card-pick-stats.service';
import { FIRST_RELEASE_YEAR_CODES } from './first-release-year-codes';

// Card metadata: structural/effect data is imported from cards.cdb (itself a
// sqlite db with datas/texts tables, aligned by rowid).  The browser-visible
// card name prefers the external exact-code ygocdb mapping.  When all of its
// localized fields are blank, artwork may inherit the original's mapping;
// cards.cdb's literal texts.name remains the final fallback.
// Match gframe/data_manager.cpp, including its explicit rule-code exception.
export function cardAliasKind(code: number, alias: number): 'artwork' | 'rule' | undefined {
  if (!alias || alias === code) return undefined;
  return code !== 5405695 && Math.abs(code - alias) < 20 ? 'artwork' : 'rule';
}

export interface CardInfo {
  code: number;
  name: string;
  type: number;
  desc: string;
  level: number;
  lscale: number;
  rscale: number;
  linkMarkers: number;
  race: number;
  attribute: number;
  atk: number;
  def: number;
  alias: number;
  aliasName?: string;
  aliasKind?: 'artwork' | 'rule';
  releaseYear?: number;
  setCodes: number[];
  setNames: string[];
  /** Only populated by public pool-card responses; false means search hit is outside the pool. */
  inPool?: boolean;
  inCandidate?: boolean;
  poolStatus?: 'in_pool' | 'not_in_pool' | 'in_candidate';
  pickStats?: CardPickStat[];
}

interface DataRow {
  id: number;
  type: number;
  level: number;
  race: number;
  attribute: number;
  atk: number;
  def: number;
  alias: number;
  setcode_text: string;
}

interface TextRow {
  id: number;
  name: string;
  desc: string;
}

interface CardRow {
  code: number;
  name: string;
  type: number;
  desc: string;
  level: number;
  race: number;
  attribute: number;
  atk: number;
  def: number;
  alias: number;
  lscale: number;
  rscale: number;
  link_markers: number;
  setcodes_json: string;
  setnames_json: string;
  search_text: string;
  metadata_version: number;
}

interface CardCacheVersionRow {
  c: number;
  current: number;
}

// Re-index existing card caches when the imported search/field metadata shape
// or the card-name source changes instead of serving a partially populated old
// cache.  Version 6 stores the display name, localized name variants and the
// cards.cdb texts.name final fallback in the searchable index.
const CARD_METADATA_VERSION = 6;
const MONSTER = 0x1;
const LINK = 0x4000000;
/** YGOPro TYPE_TOKEN; generated token/derivative cards are not pool cards. */
export const TYPE_TOKEN = 0x4000;

const firstReleaseYears = new Map<number, number>();
for (const [year, codes] of Object.entries(FIRST_RELEASE_YEAR_CODES)) {
  for (const code of codes) firstReleaseYears.set(code, Number(year));
}

function firstReleaseYear(code: number, alias: number): number | undefined {
  return firstReleaseYears.get(code) ?? (cardAliasKind(code, alias) === 'artwork' ? firstReleaseYears.get(alias) : undefined);
}

type YgocdbCardRecord = {
  id?: unknown;
  cn_name?: unknown;
  sc_name?: unknown;
  md_name?: unknown;
  nwbbs_n?: unknown;
  cnocg_n?: unknown;
  jp_ruby?: unknown;
  jp_name?: unknown;
  en_name?: unknown;
};

export interface CardNameEntry {
  /** Name shown to users (sc_name -> md_name -> jp_name -> cn_name -> en_name). */
  displayName: string;
  /** Every localized/printed name used by card search, in source order. */
  searchNames: string[];
  localizedNames: { sc: string; nw: string; jp: string; en: string };
}

const CARD_NAME_FIELDS = [
  'cn_name', 'sc_name', 'md_name', 'nwbbs_n', 'cnocg_n', 'jp_ruby', 'jp_name', 'en_name',
] as const;

/**
 * Select the literal name exposed to clients from one ygocdb record.
 * Whitespace-only values are treated as missing so a blank sc_name cannot
 * mask a useful md_name, jp_name, cn_name or en_name.
 */
export function selectYgocdbCardName(record: YgocdbCardRecord | null | undefined): string {
  for (const key of ['sc_name', 'md_name', 'jp_name', 'cn_name', 'en_name'] as const) {
    const value = record?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function cardNameEntry(record: YgocdbCardRecord): CardNameEntry {
  const searchNames: string[] = [];
  const seen = new Set<string>();
  for (const key of CARD_NAME_FIELDS) {
    const value = record[key];
    if (typeof value !== 'string') continue;
    const name = value.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    searchNames.push(name);
  }
  const name = (key: keyof YgocdbCardRecord) => typeof record[key] === 'string' ? (record[key] as string).trim() : '';
  return { displayName: selectYgocdbCardName(record), searchNames,
    localizedNames: { sc: name('sc_name'), nw: name('nwbbs_n'), jp: name('jp_name'), en: name('en_name') } };
}

/**
 * Read the code -> card-name index used by the API.  The source
 * file is intentionally a runtime asset (assets/ is not tracked by Git), so
 * malformed or unavailable files fail closed to an empty map.  The importer
 * then uses the exact CDB name as a documented final fallback.
 */
export function readCardNameEntries(file: string): Map<number, CardNameEntry> {
  const out = new Map<number, CardNameEntry>();
  if (!file || !fs.existsSync(file)) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.warn(`card name mapping parse failed (${file}):`, (error as Error).message);
    return out;
  }
  const records: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? Object.values(parsed as Record<string, unknown>)
      : [];
  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const record = raw as YgocdbCardRecord;
    const id = typeof record.id === 'number'
      ? record.id
      : typeof record.id === 'string' && /^\d+$/.test(record.id.trim())
        ? Number(record.id)
        : NaN;
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const entry = cardNameEntry(record);
    // A malformed export can contain the same code more than once. Prefer a
    // non-empty name while retaining the first-seen value for deterministic
    // results when both records are populated.
    const previous = out.get(id);
    if (!previous) {
      out.set(id, entry);
      continue;
    }
    const mergedNames = [...previous.searchNames];
    const seen = new Set(mergedNames);
    for (const name of entry.searchNames) {
      if (!seen.has(name)) {
        seen.add(name);
        mergedNames.push(name);
      }
    }
    out.set(id, {
      displayName: previous.displayName || entry.displayName,
      localizedNames: {
        sc: previous.localizedNames.sc || entry.localizedNames.sc,
        nw: previous.localizedNames.nw || entry.localizedNames.nw,
        jp: previous.localizedNames.jp || entry.localizedNames.jp,
        en: previous.localizedNames.en || entry.localizedNames.en,
      },
      searchNames: mergedNames,
    });
  }
  return out;
}

/** Read only the exact-code -> display-name portion of the name index. */
export function readCardNameMap(file: string): Map<number, string> {
  return new Map([...readCardNameEntries(file)].map(([id, entry]) => [id, entry.displayName]));
}

const RACE_NAMES = Object.fromEntries(CARD_RACES.map(([bit, name]) => [bit, name]));
const ATTRIBUTE_NAMES = Object.fromEntries(CARD_ATTRIBUTES.map(([bit, name]) => [bit, name]));

function bitLabels(value: number, labels: Record<number, string>): string[] {
  return Object.entries(labels).filter(([bit]) => (value & Number(bit)) !== 0).map(([, label]) => label);
}

function typeLabels(type: number): string[] {
  const out: string[] = [];
  if (type & MONSTER) {
    if (type & 0x40) out.push('融合');
    if (type & 0x2000) out.push('同调');
    if (type & 0x800000) out.push('XYZ', '超量');
    if (type & 0x4000000) out.push('连接', 'Link');
    if (type & 0x1000000) out.push('灵摆');
    if (type & 0x1000) out.push('调整');
    if (type & 0x200000) out.push('反转');
    if (type & 0x10) out.push('通常');
    if (type & 0x20) out.push('效果');
    out.push('怪兽');
  } else if (type & 0x2) {
    if (type & 0x10000) out.push('速攻');
    else if (type & 0x20000) out.push('永续');
    else if (type & 0x40000) out.push('装备');
    else if (type & 0x80000) out.push('场地');
    if (type & 0x100000) out.push('仪式');
    out.push('魔法');
  } else if (type & 0x4) {
    if (type & 0x20000) out.push('永续');
    else if (type & 0x100000) out.push('反击');
    out.push('陷阱');
  }
  return out;
}

export function parseSetCodes(raw: string): number[] {
  let packed: bigint;
  try { packed = BigInt.asUintN(64, BigInt(raw || '0')); } catch { return []; }
  const out: number[] = [];
  for (let i = 0n; i < 4n; i++) {
    const code = Number((packed >> (i * 16n)) & 0xffffn);
    if (code) out.push(code);
  }
  return out;
}

function parseMetadataArray(raw: string | null | undefined): unknown[] {
  try {
    const value = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function baseCardFieldCodes(setCodes: readonly number[]): number[] {
  return [...new Set(setCodes.map((code) => code & 0xfff).filter(Boolean))];
}

export function decodeCardFields(type: number, packedLevelValue: number, rawDefense: number) {
  const packedLevel = Number(packedLevelValue ?? 0) >>> 0;
  return {
    level: packedLevel & 0xff,
    lscale: (packedLevel >>> 24) & 0xff,
    rscale: (packedLevel >>> 16) & 0xff,
    linkMarkers: type & 0x4000000 ? Number(rawDefense ?? 0) : 0,
    defense: Number(rawDefense ?? 0),
  };
}

function readSetNames(file: string): Map<number, string> {
  const out = new Map<number, string>();
  if (!file || !fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*!setname\s+(0x[0-9a-fA-F]+|\d+)\s+([^\t\r\n]+)/);
    if (m) out.set(Number(m[1]), m[2].trim());
  }
  return out;
}

function resolveStringsConf(configured: string, cdbPath: string): string {
  const candidates = [
    configured,
    path.join(path.dirname(cdbPath), 'strings.conf'),
    path.join(process.cwd(), 'ygopro', 'strings.conf'),
    path.join(process.cwd(), 'srvpro', 'ygopro', 'strings.conf'),
  ].filter(Boolean);
  return candidates.find((candidate, index) => candidates.indexOf(candidate) === index && fs.existsSync(candidate)) ?? '';
}

export function isExtraDeckType(type: number): boolean {
  // this codebase's TYPES_EXTRA_DECK (FUSION 0x40 | SYNCHRO 0x2000 | XYZ 0x800000 | LINK 0x4000000)
  return (type & 0x4802040) !== 0;
}

// Top-level databases use the same precedence as Linux LoadExpansions().
export function cardDatabasePaths(base: string): string[] {
  if (!fs.existsSync(base)) return [];
  const dir = path.join(path.dirname(base), 'expansions');
  return [base, ...(fs.existsSync(dir)
    ? fs.readdirSync(dir).filter(name => name.endsWith('.cdb') && fs.statSync(path.join(dir, name)).isFile()).sort().map(name => path.join(dir, name))
    : [])];
}

interface CardSearchOptions {
  codes?: ReadonlySet<number>;
  offset?: number;
  filters?: CardSearchFilters;
  sort?: CardSearchSort;
  browse?: boolean;
  codeOrder?: ReadonlyMap<number, number>;
}

type SearchCardRow = Pick<CardRow, 'code' | 'name' | 'type' | 'level' | 'atk' | 'def' | 'race' | 'attribute' | 'alias' | 'link_markers'>;

const CATALOG_PAGE_SIZE = 24;

function artworkRepresentatives(rows: readonly Pick<CardRow, 'code' | 'alias'>[]): ReadonlyMap<number, number> {
  const eligible = new Set(rows.map(({ code }) => code));
  const parents = new Map<number, number>();
  function representative(code: number): number {
    let parent = parents.get(code);
    while (parent !== undefined) {
      code = parent;
      parent = parents.get(code);
    }
    return code;
  }
  for (const { code, alias } of rows) {
    if (!eligible.has(alias) || cardAliasKind(code, alias) !== 'artwork') continue;
    const a = representative(code);
    const b = representative(alias);
    // Linking only to a lower code keeps the minimum even across chains or cycles.
    if (a !== b) parents.set(Math.max(a, b), Math.min(a, b));
  }
  for (const code of parents.keys()) parents.set(code, representative(code));
  return parents;
}

function inRange(value: number, { min, max }: CardSearchRange): boolean {
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

const subtypeMasks = new Map<number, number>();
for (const [category, flag] of Object.values(CARD_SUBTYPES)) {
  if (typeof flag === 'number') subtypeMasks.set(category, (subtypeMasks.get(category) ?? 0) | flag);
}

export function compileSubtypeMatcher(expression: CardSubtypeExpression): (type: number) => boolean {
  if (typeof expression === 'string') {
    const [category, flag] = CARD_SUBTYPES[expression];
    if (flag === 'any') return (type) => (type & category) !== 0;
    if (flag === 'main-deck' || flag === 'extra-deck') {
      const extraDeck = flag === 'extra-deck';
      return (type) => (type & category) !== 0 && isExtraDeckType(type) === extraDeck;
    }
    const mask = subtypeMasks.get(category) ?? 0;
    return (type) => (type & category) !== 0 && (flag ? (type & flag) !== 0 : (type & mask) === 0);
  }
  if (expression.operator === 'not') {
    const matches = compileSubtypeMatcher(expression.operand);
    return (type) => !matches(type);
  }
  const left = compileSubtypeMatcher(expression.left);
  const right = compileSubtypeMatcher(expression.right);
  return expression.operator === 'and'
    ? (type) => left(type) && right(type)
    : (type) => left(type) || right(type);
}

function matchesFilters(card: SearchCardRow, filters: CardSearchFilters): boolean {
  const { type, attribute, race, level, atk, def, link_markers: markers } = card;
  if (filters.category && !(type & filters.category)) return false;
  if (filters.attributes && (!(type & MONSTER) || !(attribute & filters.attributes))) return false;
  if (filters.races && (!(type & MONSTER) || !(race & filters.races))) return false;
  if (filters.level && (!(type & MONSTER) || !inRange(level, filters.level))) return false;
  if (filters.atk && (!(type & MONSTER) || !inRange(Math.max(0, atk), filters.atk))) return false;
  if (filters.def && (!(type & MONSTER) || (type & LINK) || !inRange(Math.max(0, def), filters.def))) return false;
  if (filters.year) {
    const year = firstReleaseYear(card.code, card.alias);
    if (year === undefined || !inRange(year, filters.year)) return false;
  }
  if (filters.linkMarkers && (!(type & LINK) || (markers & filters.linkMarkers) !== filters.linkMarkers)) return false;
  if (filters.linkCount) {
    if (!(type & LINK)) return false;
    const count = CARD_LINK_DIRECTIONS.filter(([bit]) => (markers & bit) !== 0).length;
    if (!inRange(count, filters.linkCount)) return false;
  }
  return true;
}

@Injectable()
export class CardsService {
  private loaded = false;
  private catalogVersion: string | null = null;
  private catalogTime: string | null = null;
  private fieldSizes?: ReadonlyMap<number, number>;
  private artworkCodes?: ReadonlyMap<number, number>;
  private readonly canonicalCodes = new Map<number, number>();
  private readonly cardSearchNames = new Map<number, string[]>();
  private readonly localizedCardNames = new Map<number, CardNameEntry['localizedNames']>();
  private cdbMetadataLoaded = false;
  private expansionPicDirs: string[] | null = null;

  ensureLoaded(): void {
    if (this.loaded) return;
    const db = getDb();
    let cdbPath = config.server.cardsCdb;
    if (!fs.existsSync(cdbPath)) {
      cdbPath = path.join(__dirname, '..', '..', '..', '..', config.server.cardsCdb);
    }
    this.cdbMetadataLoaded = fs.existsSync(cdbPath);
    // Load the name index even when the metadata rows are already current so
    // ranking can recognize localized aliases without another database read.
    const cardNameEntries = readCardNameEntries(config.server.cardNamesJson);
    this.cardSearchNames.clear();
    this.localizedCardNames.clear();
    for (const [code, entry] of cardNameEntries) this.cardSearchNames.set(code, entry.searchNames);
    for (const [code, entry] of cardNameEntries) this.localizedCardNames.set(code, entry.localizedNames);
    const cache = db.prepare(
      'SELECT count(*) AS c, sum(CASE WHEN metadata_version>=? THEN 1 ELSE 0 END) AS current FROM cards',
    ).get(CARD_METADATA_VERSION) as CardCacheVersionRow;
    // The SQLite cache does not know when cards.cdb is replaced by a resource
    // deployment.  Re-index a real CDB on every process start so newly synced
    // rows and changed text are visible immediately; retain the early return
    // only for the synthetic test/dev catalogue used when no CDB is present.
    if (!this.cdbMetadataLoaded && cache.c > 0 && cache.current === cache.c) {
      this.loaded = true;
      return;
    }
    if (fs.existsSync(cdbPath)) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Database = require('better-sqlite3');
      const sources = cardDatabasePaths(cdbPath);
      // Capture the time of the actual inputs. Later file swaps should not
      // change what the portal reports until the catalogue is reloaded.
      const modified = Math.max(...sources.map(file => fs.statSync(file).mtimeMs));
      const digests = sources.map(file => createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
      const digest = createHash('sha256').update(digests.join('')).digest('hex');
      const sourceTime = Number.isFinite(modified) && modified > 0 ? new Date(modified).toISOString() : null;
      const dataByCode = new Map<number, DataRow>();
      const nameByRow = new Map<number, TextRow>();
      // Match the host: base first, then top-level expansions in filename order.
      // Read everything before replacing the cache so an invalid CDB fails atomically.
      for (const source of sources) {
        const cdb = new Database(source, { readonly: true });
        try {
          // cdb quirk: `id` is the INTEGER PRIMARY KEY (rowid alias) — select by `id`, not `rowid`
          const datas = cdb.prepare('SELECT id, type, level, race, attribute, atk, def, alias, CAST(setcode AS TEXT) AS setcode_text FROM datas').all() as DataRow[];
          const texts = cdb.prepare('SELECT id, name, desc FROM texts').all() as TextRow[];
          for (const d of datas) dataByCode.set(d.id, d);
          for (const t of texts) nameByRow.set(t.id, t);
        } finally {
          cdb.close();
        }
      }
      if (cardNameEntries.size === 0) {
        console.warn(`card name mapping is empty or unavailable (${config.server.cardNamesJson}); using literal cards.cdb names as fallback`);
      }
      const setNameMap = readSetNames(resolveStringsConf(config.server.stringsConf, cdbPath));
      const insert = db.prepare(
        `INSERT OR REPLACE INTO cards
         (code, name, type, desc, level, lscale, rscale, link_markers, race, attribute, atk, def, alias,
          setcodes_json, setnames_json, search_text, metadata_version)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      );
      const catalogTime = db.transaction(() => {
        // A metadata rebuild is a snapshot replacement, not an upsert. If a
        // newer cards.cdb removed an entry, retaining the stale old row would
        // make it searchable and eligible for future pools indefinitely.
        db.prepare('DELETE FROM cards').run();
        for (const d of dataByCode.values()) {
          const t = nameByRow.get(d.id);
          // Artwork keeps its exact identity/image but can inherit the original's
          // localized name. A rules-name alias never replaces the printed name.
          const artwork = cardAliasKind(d.id, d.alias) === 'artwork';
          const originalEntry = artwork ? cardNameEntries.get(d.alias) : undefined;
          const mappedName = cardNameEntries.get(d.id)?.displayName?.trim() || originalEntry?.displayName?.trim() || '';
          const literalName = mappedName || String(t?.name ?? '').trim();
          const searchNames = [...(cardNameEntries.get(d.id)?.searchNames ?? []), ...(originalEntry?.searchNames ?? [])];
          this.cardSearchNames.set(d.id, searchNames);
          const { level, lscale, rscale, linkMarkers, defense } = decodeCardFields(d.type, d.level, d.def);
          const setCodes = parseSetCodes(d.setcode_text);
          const setNames = setCodes.map((c) => setNameMap.get(c)).filter((x): x is string => !!x);
          const labels = [
            ...searchNames,
            literalName, String(t?.name ?? '').trim(), String(d.id), String(d.id).padStart(8, '0'), t?.desc ?? '',
            ...typeLabels(d.type), ...bitLabels(d.race ?? 0, RACE_NAMES), ...bitLabels(d.attribute ?? 0, ATTRIBUTE_NAMES),
            `等级 ${level}`, `星级 ${level}`, `攻击力 ${d.atk ?? 0}`,
            ...(d.type & 0x4000000 ? [] : [`守备力 ${defense}`]),
            ...(d.type & 0x800000 ? [`阶级 ${level}`, `RANK ${level}`] : []),
            ...(d.type & 0x4000000 ? [`LINK ${level}`, `LINK-${level}`, `连接标记 ${linkMarkers}`] : []),
            ...(d.type & 0x1000000 ? [`刻度 ${lscale} ${rscale}`] : []),
            ...setNames,
            ...setCodes.flatMap((code) => [String(code), `0x${code.toString(16)}`]),
          ];
          insert.run(d.id, literalName, d.type, t?.desc ?? '', level, lscale, rscale, linkMarkers,
            d.race ?? 0, d.attribute ?? 0, d.atk ?? 0, defense, d.alias ?? 0,
            JSON.stringify(setCodes), JSON.stringify(setNames), labels.join(' ').normalize('NFKC').toLowerCase(), CARD_METADATA_VERSION);
        }
        // Only a successful import records the original time. Touching files
        // during a redeploy or restoring a backup must not advance it.
        const key = 'catalog.sha256.' + digest;
        db.prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .run(key, JSON.stringify({ digests, sourceTime }), new Date().toISOString());
        const row = db.prepare('SELECT value FROM app_settings WHERE key=?').get(key) as { value: string };
        return (JSON.parse(row.value) as { sourceTime: string | null }).sourceTime;
      })();
      this.catalogTime = catalogTime;
      this.catalogVersion = digest.slice(0, 12);
    } else {
      // synthetic pool for tests/dev without a cdb
      const insert = db.prepare(`INSERT OR REPLACE INTO cards
        (code, name, type, desc, level, race, attribute, atk, def, alias, search_text, metadata_version)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
      db.transaction(() => {
        db.prepare('DELETE FROM cards').run();
        for (let i = 0; i < 500; i++) {
          // every 10th card is an extra-deck monster (XYZ 0x800000) for zone tests
          const type = i % 10 === 0 ? 0x800021 : 0x21;
          insert.run(10000 + i, `测试卡牌 ${i + 1}`, type, '测试用效果文本', 4, 0, 0, 1500, 1000, 0,
            `测试卡牌 ${i + 1} ${10000 + i} 测试用效果文本`, CARD_METADATA_VERSION);
        }
      })();
    }
    this.loaded = true;
  }

  catalogVersionId(): string | null {
    this.ensureLoaded();
    return this.catalogVersion;
  }

  catalogUpdatedAt(): string | null {
    this.ensureLoaded();
    return this.catalogTime;
  }

  allCodes(): number[] {
    this.ensureLoaded();
    return (getDb().prepare('SELECT code FROM cards ORDER BY code').all() as CardRow[]).map((r) => r.code);
  }

  get(code: number): CardInfo | null {
    this.ensureLoaded();
    const r = getDb().prepare('SELECT * FROM cards WHERE code=?').get(code) as CardRow | undefined;
    if (!r) return null;
    return this.toInfo(r);
  }

  /** Inventory checks need types only, never descriptions or alias lookups. */
  typesFor(codes: readonly number[]): Map<number, number> {
    this.ensureLoaded();
    const requested = [...new Set(codes)];
    const types = new Map<number, number>();
    for (let offset = 0; offset < requested.length; offset += 500) {
      const batch = requested.slice(offset, offset + 500);
      const query = 'SELECT code, type FROM cards WHERE code IN (' + batch.map(() => '?').join(',') + ')';
      for (const row of getDb().prepare(query).all(...batch) as { code: number; type: number }[]) {
        types.set(row.code, row.type);
      }
    }
    return types;
  }

  /** Batch exact-code lookup while preserving first-seen request order. */
  getMany(codes: readonly number[]): CardInfo[] {
    this.ensureLoaded();
    const requested = [...new Set(codes.filter((code) => Number.isSafeInteger(code) && code > 0))];
    if (requested.length === 0) return [];
    const byCode = new Map<number, CardRow>();
    // Stay below conservative SQLite bind-variable limits used by older builds.
    for (let offset = 0; offset < requested.length; offset += 500) {
      const batch = requested.slice(offset, offset + 500);
      const placeholders = batch.map(() => '?').join(',');
      const rows = getDb().prepare(`SELECT * FROM cards WHERE code IN (${placeholders})`).all(...batch) as CardRow[];
      for (const row of rows) byCode.set(row.code, row);
    }
    return requested.map((code) => byCode.get(code)).filter((row): row is CardRow => !!row).map((row) => this.toInfo(row));
  }

  /** Exact card-table row for a submitted code, without applying datas.alias. */
  getLiteral(code: number): CardInfo | null {
    this.ensureLoaded();
    const r = getDb().prepare('SELECT * FROM cards WHERE code=?').get(code) as CardRow | undefined;
    return r ? this.toInfo(r) : null;
  }

  localizedNames(code: number): CardNameEntry['localizedNames'] {
    this.ensureLoaded();
    const card = this.get(code);
    const exact = this.localizedCardNames.get(code);
    const original = card?.aliasKind === 'artwork' ? this.localizedCardNames.get(card.alias) : undefined;
    return {
      sc: exact?.sc || original?.sc || '', nw: exact?.nw || original?.nw || '',
      jp: exact?.jp || original?.jp || '', en: exact?.en || original?.en || '',
    };
  }

  private toInfo(r: CardRow): CardInfo {
    return {
      code: r.code,
      name: r.name,
      type: r.type,
      desc: r.desc ?? '',
      level: r.level ?? 0,
      lscale: r.lscale ?? 0,
      rscale: r.rscale ?? 0,
      linkMarkers: r.link_markers ?? 0,
      race: r.race ?? 0,
      attribute: r.attribute ?? 0,
      atk: r.atk ?? 0,
      def: r.def ?? 0,
      alias: r.alias ?? 0,
      aliasKind: cardAliasKind(r.code, r.alias ?? 0),
      releaseYear: firstReleaseYear(r.code, r.alias ?? 0),
      aliasName: r.alias && r.alias !== r.code ? (getDb().prepare('SELECT name FROM cards WHERE code=?').get(r.alias) as { name: string } | undefined)?.name ?? '' : '',
      setCodes: parseMetadataArray(r.setcodes_json).filter((value): value is number => typeof value === 'number'),
      setNames: parseMetadataArray(r.setnames_json).filter((value): value is string => typeof value === 'string'),
    };
  }

  // Resolve the YGOPro rules identity without changing the externally visible
  // card identity. Alias chains are unusual but possible in imported data;
  // the visited set prevents malformed cycles from looping forever.
  canonicalCode(code: number): number {
    this.ensureLoaded();
    const cached = this.canonicalCodes.get(code);
    if (cached !== undefined) return cached;
    let current = code;
    const visited = new Set<number>();
    while (!visited.has(current)) {
      visited.add(current);
      const r = getDb().prepare('SELECT alias FROM cards WHERE code=?').get(current) as { alias: number } | undefined;
      if (!r || !r.alias || r.alias === current) {
        for (const visitedCode of visited) this.canonicalCodes.set(visitedCode, current);
        return current;
      }
      current = r.alias;
    }
    // Malformed cyclic alias data still needs one stable rules key so that
    // copy-limit accounting cannot depend on which member was queried first.
    const canonical = Math.min(...visited);
    for (const visitedCode of visited) this.canonicalCodes.set(visitedCode, canonical);
    return canonical;
  }

  // Card-pool identity is the exact printed code. `datas.alias` is a rules
  // relationship, not a reason to remove a physical card from a cube.
  poolCodes(): number[] {
    this.ensureLoaded();
    return (getDb().prepare(`SELECT code FROM cards WHERE (type & ${TYPE_TOKEN})=0 ORDER BY code`).all() as { code: number }[])
      .map((row) => row.code);
  }

  /** Lowest eligible code in the artwork group, independent of rules-name aliases. */
  artworkCode(code: number): number {
    this.ensureLoaded();
    if (!this.artworkCodes) {
      const rows = getDb().prepare(`SELECT code, alias FROM cards WHERE (type & ${TYPE_TOKEN}) = 0`)
        .all() as Pick<CardRow, 'code' | 'alias'>[];
      this.artworkCodes = artworkRepresentatives(rows);
    }
    return this.artworkCodes.get(code) ?? code;
  }

  deckCopyKeys(code: number): DraftCopyKeys {
    return { artwork: this.artworkCode(code), rulesName: this.canonicalCode(code) };
  }

  /** Base-field membership across eligible card identities in the complete catalog. */
  poolFieldSizes(): ReadonlyMap<number, number> {
    this.ensureLoaded();
    if (this.fieldSizes) return this.fieldSizes;
    const rows = getDb().prepare(`SELECT code, alias, setcodes_json FROM cards
      WHERE code > 0 AND code < 100000000 AND (type & ${TYPE_TOKEN}) = 0`)
      .all() as Pick<CardRow, 'code' | 'alias' | 'setcodes_json'>[];
    const artworkParents = artworkRepresentatives(rows);

    const sizes = new Map<number, number>();
    for (const { code, setcodes_json } of rows) {
      if (artworkParents.has(code)) continue;
      const setCodes = parseMetadataArray(setcodes_json).filter((value): value is number => typeof value === 'number');
      for (const field of baseCardFieldCodes(setCodes)) sizes.set(field, (sizes.get(field) ?? 0) + 1);
    }
    this.fieldSizes = sizes;
    return sizes;
  }

  isExtraDeck(code: number): boolean {
    const c = this.get(code);
    return c ? isExtraDeckType(c.type) : false;
  }

  /**
   * Search literal card rows by an AND query and rank name hits first.
   *
   * The old implementation treated the whole query as one substring and
   * applied a default LIMIT 50.  That made a normal space-separated query
   * fail and silently hid cards after the first page (the draft UI then cut
   * that result to 30 as well).  Search is intentionally uncapped by default;
   * callers that need a bounded result can still pass an explicit limit.
   *
   * Ranking is deterministic:
   *  1. cards matching more query tokens in the literal card name;
   *  2. for ties, a name hit on an earlier token wins;
   *  3. code order is the stable final tie-breaker.
   * A card only enters the result when every token occurs somewhere in its
   * indexed text (name, description, fields, type/stat labels, or code).
   */
  search(q: string, limit?: number, options?: CardSearchOptions): CardInfo[] {
    return this.searchPage(q, limit, options).cards;
  }

  searchCatalog({ query, page, filters, sort }: CardSearchParams, codes?: ReadonlySet<number>, codeOrder?: ReadonlyMap<number, number>): CardSearchPage {
    const result = this.searchPage(query, CATALOG_PAGE_SIZE, { codes, filters, sort, codeOrder, offset: page * CATALOG_PAGE_SIZE, browse: true });
    const totalPages = Math.ceil(result.totalCount / CATALOG_PAGE_SIZE);
    return { ...result, totalPages, hasMore: page + 1 < totalPages };
  }

  /** Search names with one result per artwork group, optionally within a pool. */
  searchCatalogNames(
    { query, page }: Pick<CardSearchParams, 'query' | 'page'>, codes?: ReadonlySet<number>, codeOrder?: ReadonlyMap<number, number>,
  ): CardSearchPage {
    this.ensureLoaded();
    const tokens = cardQueryTokens(query);
    if (tokens.length === 0 && !codes) return { cards: [], totalCount: 0, totalPages: 0, hasMore: false };
    const rows = getDb().prepare(`SELECT code, name FROM cards WHERE (type & ${TYPE_TOKEN}) = 0`)
      .all() as Pick<CardRow, 'code' | 'name'>[];
    const matchingCodes = new Set<number>();
    for (const row of rows) {
      const names = this.searchNames(row);
      const representative = this.artworkCode(row.code);
      if ((!codes || codes.has(representative)) && tokens.every((token) => names.some((name) => name.includes(token)))) {
        matchingCodes.add(representative);
      }
    }
    const ordered = [...matchingCodes].sort((a, b) => (codeOrder ? (codeOrder.get(a) ?? 0) - (codeOrder.get(b) ?? 0) : 0) || a - b);
    const totalCount = ordered.length;
    const totalPages = Math.ceil(totalCount / CATALOG_PAGE_SIZE);
    const cards = this.getMany(ordered.slice(page * CATALOG_PAGE_SIZE, (page + 1) * CATALOG_PAGE_SIZE));
    return { cards, totalCount, totalPages, hasMore: page + 1 < totalPages };
  }

  searchPage(q: string, limit?: number, {
    codes, offset = 0, filters = {}, sort = 'relevance', browse = false, codeOrder,
  }: CardSearchOptions = {}): { cards: CardInfo[]; totalCount: number } {
    this.ensureLoaded();
    const tokens = cardQueryTokens(String(q ?? ''));
    if (!tokens.length && !browse) return { cards: [], totalCount: 0 };
    const subtype = filters.subtype ? parseCardSubtypeExpression(filters.subtype) : undefined;
    if (subtype === null) return { cards: [], totalCount: 0 };
    const matchesSubtype = subtype ? compileSubtypeMatcher(subtype) : undefined;

    // search_text is normalized at import time. Escape LIKE metacharacters so
    // a user searching for '%' or '_' still gets literal matching semantics.
    const escapeLike = (token: string) => token.replace(/[\\%_]/g, '\\$&');
    const clauses = [`(type & ${TYPE_TOKEN}) = 0`, ...tokens.map(() => "search_text LIKE ? ESCAPE '\\'")];
    const rows = getDb()
      .prepare(`SELECT code, name, type, level, atk, def, race, attribute, alias, link_markers
        FROM cards WHERE ${clauses.join(' AND ')} ORDER BY code`)
      .all(...tokens.map((token) => `%${escapeLike(token)}%`)) as SearchCardRow[];

    const matchingRows = rows.filter((row) => (!codes || codes.has(row.code))
      && (!matchesSubtype || matchesSubtype(row.type)) && matchesFilters(row, filters));
    const totalCount = matchingRows.length;
    if (offset >= totalCount) return { cards: [], totalCount };
    const end = limit !== undefined && Number.isFinite(limit)
      ? offset + Math.max(0, Math.floor(limit))
      : undefined;
    let ordered: SearchCardRow[];
    if (codeOrder) {
      ordered = matchingRows.sort((a, b) => (codeOrder.get(a.code) ?? 0) - (codeOrder.get(b.code) ?? 0) || a.code - b.code);
    } else if (sort !== 'relevance') {
      const compare = sort === 'name' ? (a: SearchCardRow, b: SearchCardRow) => a.name.localeCompare(b.name, 'zh')
        : sort === 'attack' ? (a: SearchCardRow, b: SearchCardRow) => b.atk - a.atk
          : (a: SearchCardRow, b: SearchCardRow) => b.level - a.level;
      ordered = matchingRows.sort((a, b) => compare(a, b) || a.code - b.code);
    } else {
      ordered = tokens.length ? this.rankSearch(matchingRows, tokens) : matchingRows;
    }
    return { cards: this.getMany(ordered.slice(offset, end).map(({ code }) => code)), totalCount };
  }

  private searchNames(row: Pick<CardRow, 'code' | 'name'>): string[] {
    return [...(this.cardSearchNames.get(row.code) ?? []), row.name ?? '']
      .map((name) => name.normalize('NFKC').toLowerCase());
  }

  private rankSearch(rows: SearchCardRow[], tokens: string[]): SearchCardRow[] {
    const ranked = rows.map((row) => {
      // Include the resolved display name for every row.  This is important
      // for cards whose only available name is the CDB fallback, and also
      // keeps that fallback searchable when a localized mapping exists.
      const names = this.searchNames(row);
      // A token counts as a name hit when it occurs in any localized name,
      // while the display name remains the localized fallback selected above.
      const nameMatches = tokens.map((token) => names.some((name) => name.includes(token)));
      return { row, nameMatches, nameMatchCount: nameMatches.filter(Boolean).length };
    });
    ranked.sort((a, b) => {
      if (a.nameMatchCount !== b.nameMatchCount) return b.nameMatchCount - a.nameMatchCount;
      for (let i = 0; i < tokens.length; i++) {
        if (a.nameMatches[i] !== b.nameMatches[i]) return a.nameMatches[i] ? -1 : 1;
      }
      return a.row.code - b.row.code;
    });

    return ranked.map(({ row }) => row);
  }

  // resolve a card image under a ygopro root: <root>/pics/<code>.jpg,
  // <root>/expansions/pics/<code>.jpg, or <root>/expansions/<pack>/pics/<code>.jpg
  resolvePicPath(code: number): string | null {
    const root = config.pics.ygoproRoot;
    if (!root || !fs.existsSync(root)) return null;
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(root);
    } catch {
      return null;
    }
    const candidates = [
      path.join(root, 'pics', `${code}.jpg`),
      path.join(root, 'expansions', 'pics', `${code}.jpg`),
    ];
    if (this.expansionPicDirs === null) {
      const expansions = path.join(root, 'expansions');
      this.expansionPicDirs = [];
      if (fs.existsSync(expansions)) {
        try {
          this.expansionPicDirs = fs.readdirSync(expansions)
            .map((entry) => path.join(expansions, entry, 'pics'));
        } catch {
          // Ignore unreadable expansion dirs. This immutable deployment asset
          // list is rebuilt when the process restarts.
        }
      }
    }
    for (const dir of this.expansionPicDirs) candidates.push(path.join(dir, `${code}.jpg`));
    for (const candidate of candidates) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const real = fs.realpathSync(candidate);
        if (real === realRoot || real.startsWith(`${realRoot}${path.sep}`)) return real;
      } catch {
        // A disappearing or unreadable asset is treated as not found.
      }
    }
    return null;
  }

  // low-res avif thumbnail stored server-side: <avifDir>/<code>.avif (dev_docs/06 §5)
  resolveAvifPath(code: number): string | null {
    const dir = config.pics.avifDir;
    if (!dir || !fs.existsSync(dir)) return null;
    const file = path.join(dir, `${code}.avif`);
    if (!fs.existsSync(file)) return null;
    try {
      const root = fs.realpathSync(dir);
      const real = fs.realpathSync(file);
      return real === root || real.startsWith(`${root}${path.sep}`) ? real : null;
    } catch {
      return null;
    }
  }
}
