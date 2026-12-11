import { t } from '@grafana/i18n';
import { isRecord } from 'app/core/utils/isRecord';
import { isDashboardV2Spec } from 'app/features/dashboard/api/utils';

import { jsonDiff } from './utils';

const GRID_COLUMNS = 24;

export interface GridPos {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NormalizedQuery {
  refId: string;
  text: string;
}

export interface NormalizedPanel {
  key: string;
  title: string;
  type: string;
  datasource: string;
  targets: NormalizedQuery[];
  thresholds: string;
  gridPos: GridPos;
  section?: string;
  /** Panel JSON with the fields already reported elsewhere removed, so a raw diff only counts leftovers. */
  comparable: Record<string, unknown>;
}

export interface NormalizedTab {
  key: string;
  title: string;
  panels: NormalizedPanel[];
}

export interface NormalizedLayout {
  /** True when the dashboard's top-level layout is tabs. A single pseudo-tab is not tabbed. */
  isTabbed: boolean;
  tabs: NormalizedTab[];
}

export type FieldChangeKind = 'title' | 'type' | 'datasource' | 'query' | 'thresholds' | 'position' | 'other';

export interface FieldChange {
  kind: FieldChangeKind;
  label: string;
  before?: string;
  after?: string;
}

export type PanelStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface PanelDiff {
  key: string;
  status: PanelStatus;
  /** Position or size changed. A move by itself stays `unchanged`. */
  moved: boolean;
  before?: NormalizedPanel;
  after?: NormalizedPanel;
  changes: FieldChange[];
}

export interface DiffedTab {
  key: string;
  title: string;
  panels: PanelDiff[];
}

export interface VisualDiff {
  showTabs: boolean;
  tabs: DiffedTab[];
}

const QUERY_TEXT_FIELDS = ['expr', 'query', 'rawSql', 'target'] as const;

export function normalizeLayout(data: unknown): NormalizedLayout {
  if (isDashboardV2Spec(data)) {
    return normalizeV2(data);
  }
  return normalizeV1(data);
}

export function diffPanels(base: unknown, next: unknown): VisualDiff {
  const baseLayout = normalizeLayout(base);
  const nextLayout = normalizeLayout(next);
  return {
    showTabs: baseLayout.isTabbed || nextLayout.isTabbed,
    tabs: matchTabs(baseLayout.tabs, nextLayout.tabs),
  };
}

function normalizeV1(data: unknown): NormalizedLayout {
  const panels: NormalizedPanel[] = [];
  const source = readArray(isRecord(data) ? data.panels : undefined);
  let section: string | undefined;

  source.forEach((panel, index) => {
    if (!isRecord(panel)) {
      return;
    }
    if (panel.type === 'row') {
      section = readString(panel.title) || undefined;
      readArray(panel.panels).forEach((child, childIndex) => {
        const normalized = normalizeV1Panel(child, childIndex, section);
        if (normalized) {
          panels.push(normalized);
        }
      });
      return;
    }
    const normalized = normalizeV1Panel(panel, index, section);
    if (normalized) {
      panels.push(normalized);
    }
  });

  return {
    isTabbed: false,
    tabs: [{ key: 'dashboard', title: '', panels: dedupeKeys(panels) }],
  };
}

function normalizeV1Panel(panel: unknown, index: number, section?: string): NormalizedPanel | undefined {
  if (!isRecord(panel) || panel.type === 'row') {
    return undefined;
  }
  const libraryUid = libraryUidOf(panel.libraryPanel);
  const id = panel.id;
  const key = libraryUid || (typeof id === 'number' || typeof id === 'string' ? String(id) : `panel-${index}`);
  const targets = readArray(panel.targets).map((target, targetIndex) => normalizeQuery(target, targetIndex));

  return {
    key,
    title: readString(panel.title),
    type: readString(panel.type),
    datasource: formatDatasource(panel.datasource),
    targets,
    thresholds: formatThresholds(readPath(panel, ['fieldConfig', 'defaults', 'thresholds'])),
    gridPos: readV1GridPos(panel.gridPos),
    section,
    comparable: v1Comparable(panel),
  };
}

function normalizeV2(data: unknown): NormalizedLayout {
  if (!isRecord(data)) {
    return emptyLayout();
  }
  const elements = isRecord(data.elements) ? data.elements : {};
  const layout = data.layout;
  if (isKind(layout, 'TabsLayout')) {
    const tabs = readArray(recordSpec(layout).tabs).map((tab, index) => normalizeV2Tab(tab, index, elements));
    return { isTabbed: true, tabs };
  }
  return {
    isTabbed: false,
    tabs: [
      {
        key: 'dashboard',
        title: '',
        panels: dedupeKeys(walkLayout(layout, elements, { yOffset: 0 }).panels),
      },
    ],
  };
}

function normalizeV2Tab(tab: unknown, index: number, elements: Record<string, unknown>): NormalizedTab {
  const spec = recordSpec(tab);
  const title = readString(spec.title) || `Tab ${index + 1}`;
  return {
    key: title,
    title,
    panels: dedupeKeys(walkLayout(spec.layout, elements, { yOffset: 0 }).panels),
  };
}

interface WalkContext {
  yOffset: number;
  section?: string;
}

interface WalkResult {
  panels: NormalizedPanel[];
  /** Height of this layout in grid rows, excluding the parent's y offset. */
  height: number;
}

function walkLayout(layout: unknown, elements: Record<string, unknown>, ctx: WalkContext): WalkResult {
  if (isKind(layout, 'GridLayout')) {
    return walkGrid(layout, elements, ctx);
  }
  if (isKind(layout, 'AutoGridLayout')) {
    return walkAutoGrid(layout, elements, ctx);
  }
  if (isKind(layout, 'RowsLayout')) {
    return walkRows(layout, elements, ctx);
  }
  if (isKind(layout, 'TabsLayout')) {
    return walkNestedTabs(layout, elements, ctx);
  }
  return { panels: [], height: 0 };
}

function walkGrid(layout: unknown, elements: Record<string, unknown>, ctx: WalkContext): WalkResult {
  const panels: NormalizedPanel[] = [];
  let height = 0;
  for (const item of readArray(recordSpec(layout).items)) {
    const spec = recordSpec(item);
    const h = positive(spec.height, 1);
    const gridPos: GridPos = {
      x: numberOf(spec.x),
      y: ctx.yOffset + numberOf(spec.y),
      w: positive(spec.width, 1),
      h,
    };
    height = Math.max(height, numberOf(spec.y) + h);
    const panel = panelFromElement(elementName(spec.element), elements, gridPos, ctx.section);
    if (panel) {
      panels.push(panel);
    }
  }
  return { panels, height };
}

function walkAutoGrid(layout: unknown, elements: Record<string, unknown>, ctx: WalkContext): WalkResult {
  const spec = recordSpec(layout);
  const columns = positive(spec.maxColumnCount, 3);
  const width = Math.max(1, Math.floor(GRID_COLUMNS / columns));
  const rowHeight = autoRowHeight(spec);
  const items = readArray(spec.items);
  const panels: NormalizedPanel[] = [];

  items.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const gridPos: GridPos = {
      x: column * width,
      y: ctx.yOffset + row * rowHeight,
      w: width,
      h: rowHeight,
    };
    const panel = panelFromElement(elementName(recordSpec(item).element), elements, gridPos, ctx.section);
    if (panel) {
      panels.push(panel);
    }
  });

  const rows = items.length === 0 ? 0 : Math.ceil(items.length / columns);
  return { panels, height: rows * rowHeight };
}

function walkRows(layout: unknown, elements: Record<string, unknown>, ctx: WalkContext): WalkResult {
  const panels: NormalizedPanel[] = [];
  let cursor = 0;
  for (const row of readArray(recordSpec(layout).rows)) {
    const spec = recordSpec(row);
    const header = spec.hideHeader === true ? 0 : 1;
    const inner = walkLayout(spec.layout, elements, {
      yOffset: ctx.yOffset + cursor + header,
      section: joinSection(ctx.section, readString(spec.title)),
    });
    panels.push(...inner.panels);
    cursor += header + inner.height;
  }
  return { panels, height: cursor };
}

/** Tabs under a row or another tab are stacked as sections so their grids do not overlap. */
function walkNestedTabs(layout: unknown, elements: Record<string, unknown>, ctx: WalkContext): WalkResult {
  const panels: NormalizedPanel[] = [];
  let cursor = 0;
  readArray(recordSpec(layout).tabs).forEach((tab, index) => {
    const spec = recordSpec(tab);
    const title = readString(spec.title) || `Tab ${index + 1}`;
    const inner = walkLayout(spec.layout, elements, {
      yOffset: ctx.yOffset + cursor,
      section: joinSection(ctx.section, title),
    });
    panels.push(...inner.panels);
    cursor += inner.height;
  });
  return { panels, height: cursor };
}

function panelFromElement(
  name: string,
  elements: Record<string, unknown>,
  gridPos: GridPos,
  section?: string
): NormalizedPanel | undefined {
  if (!name) {
    return undefined;
  }
  const element = elements[name];
  if (!isRecord(element)) {
    return undefined;
  }
  if (element.kind === 'LibraryPanel') {
    return normalizeLibraryElement(name, element, gridPos, section);
  }
  if (element.kind !== 'Panel') {
    return undefined;
  }
  const spec = recordSpec(element);
  const queries = readArray(readPath(spec, ['data', 'spec', 'queries']));
  return {
    key: name,
    title: readString(spec.title),
    type: readString(readPath(spec, ['vizConfig', 'group'])),
    datasource: datasourceFromQueries(queries),
    targets: queries.map((query, index) => normalizeV2Query(query, index)),
    thresholds: formatThresholds(readPath(spec, ['vizConfig', 'spec', 'fieldConfig', 'defaults', 'thresholds'])),
    gridPos,
    section,
    comparable: v2Comparable(element),
  };
}

function normalizeLibraryElement(
  name: string,
  element: Record<string, unknown>,
  gridPos: GridPos,
  section?: string
): NormalizedPanel {
  const spec = recordSpec(element);
  const ref = isRecord(spec.libraryPanel) ? spec.libraryPanel : {};
  return {
    key: name,
    title: readString(spec.title),
    type: 'library-panel',
    datasource: readString(ref.uid),
    targets: [],
    thresholds: '',
    gridPos,
    section,
    comparable: v2Comparable(element),
  };
}

interface TabPair {
  base?: NormalizedTab;
  next?: NormalizedTab;
  baseIndex?: number;
  nextIndex?: number;
}

function matchTabs(baseTabs: NormalizedTab[], nextTabs: NormalizedTab[]): DiffedTab[] {
  const usedNext = new Set<number>();
  const pairs: TabPair[] = baseTabs.map((base, baseIndex) => ({ base, baseIndex }));

  // Title match first, so a tab inserted between two others does not shift the later one.
  for (const pair of pairs) {
    const title = pair.base?.title ?? '';
    if (!title) {
      continue;
    }
    const nextIndex = nextTabs.findIndex((tab, index) => !usedNext.has(index) && tab.title === title);
    if (nextIndex >= 0) {
      usedNext.add(nextIndex);
      pair.next = nextTabs[nextIndex];
      pair.nextIndex = nextIndex;
    }
  }

  // Renamed or untitled tabs fall back to the same index when that tab is still free.
  for (const pair of pairs) {
    const nextIndex = pair.baseIndex ?? -1;
    if (pair.next || nextIndex < 0 || usedNext.has(nextIndex) || !nextTabs[nextIndex]) {
      continue;
    }
    usedNext.add(nextIndex);
    pair.next = nextTabs[nextIndex];
    pair.nextIndex = nextIndex;
  }

  nextTabs.forEach((next, nextIndex) => {
    if (!usedNext.has(nextIndex)) {
      pairs.push({ next, nextIndex });
    }
  });

  const ordered = orderTabPairs(pairs);
  return ordered.map((pair, index) => {
    const title = pair.next?.title || pair.base?.title || `Tab ${index + 1}`;
    return {
      key: `${title || 'tab'}-${index}`,
      title,
      panels: diffPanelLists(pair.base?.panels ?? [], pair.next?.panels ?? []),
    };
  });
}

/** Keep the newer version's tab order, and put a removed tab back where it sat before. */
function orderTabPairs(pairs: TabPair[]): TabPair[] {
  const placed = pairs
    .filter((pair) => pair.nextIndex !== undefined)
    .sort((a, b) => (a.nextIndex ?? 0) - (b.nextIndex ?? 0));
  const removed = pairs
    .filter((pair) => pair.nextIndex === undefined)
    .sort((a, b) => (a.baseIndex ?? 0) - (b.baseIndex ?? 0));

  for (const pair of removed) {
    const insertAt = placed.findIndex((item) => (item.baseIndex ?? Infinity) > (pair.baseIndex ?? Infinity));
    if (insertAt === -1) {
      placed.push(pair);
    } else {
      placed.splice(insertAt, 0, pair);
    }
  }
  return placed;
}

function diffPanelLists(basePanels: NormalizedPanel[], nextPanels: NormalizedPanel[]): PanelDiff[] {
  const nextByKey = new Map(nextPanels.map((panel) => [panel.key, panel]));
  const seen = new Set<string>();
  const diffs: PanelDiff[] = [];

  for (const before of basePanels) {
    const after = nextByKey.get(before.key);
    if (!after) {
      diffs.push({ key: before.key, status: 'removed', moved: false, before, changes: [] });
      continue;
    }
    seen.add(before.key);
    diffs.push(diffOne(before, after));
  }

  for (const after of nextPanels) {
    if (!seen.has(after.key)) {
      diffs.push({ key: after.key, status: 'added', moved: false, after, changes: [] });
    }
  }

  return diffs;
}

function diffOne(before: NormalizedPanel, after: NormalizedPanel): PanelDiff {
  const changes: FieldChange[] = [];
  if (before.title !== after.title) {
    changes.push({
      kind: 'title',
      label: t('dashboard-scene.version-history-visual-diff.change-title', 'Title'),
      before: before.title,
      after: after.title,
    });
  }
  if (before.type !== after.type) {
    changes.push({
      kind: 'type',
      label: t('dashboard-scene.version-history-visual-diff.change-type', 'Visualization'),
      before: before.type,
      after: after.type,
    });
  }
  if (before.datasource !== after.datasource) {
    changes.push({
      kind: 'datasource',
      label: t('dashboard-scene.version-history-visual-diff.change-datasource', 'Data source'),
      before: before.datasource,
      after: after.datasource,
    });
  }
  changes.push(...diffQueries(before.targets, after.targets));
  if (before.thresholds !== after.thresholds) {
    const none = t('dashboard-scene.version-history-visual-diff.change-none', 'None');
    changes.push({
      kind: 'thresholds',
      label: t('dashboard-scene.version-history-visual-diff.change-thresholds', 'Thresholds'),
      before: before.thresholds || none,
      after: after.thresholds || none,
    });
  }
  const moved = !samePos(before.gridPos, after.gridPos);
  if (moved) {
    changes.push({
      kind: 'position',
      label: t('dashboard-scene.version-history-visual-diff.change-position', 'Position'),
      before: formatPos(before.gridPos),
      after: formatPos(after.gridPos),
    });
  }
  const other = countOther(before.comparable, after.comparable);
  if (other > 0) {
    changes.push({
      kind: 'other',
      label: t('dashboard-scene.version-history-visual-diff.change-other', '', {
        count: other,
        defaultValue_one: '{{count}} other option changed',
        defaultValue_other: '{{count}} other options changed',
      }),
    });
  }
  const changed = changes.some((change) => change.kind !== 'position');
  return {
    key: before.key,
    status: changed ? 'changed' : 'unchanged',
    moved,
    before,
    after,
    changes,
  };
}

function diffQueries(before: NormalizedQuery[], after: NormalizedQuery[]): FieldChange[] {
  const beforeByRef = new Map(before.map((query) => [query.refId, query.text]));
  const afterByRef = new Map(after.map((query) => [query.refId, query.text]));
  const refIds = [...new Set([...beforeByRef.keys(), ...afterByRef.keys()])];
  const changes: FieldChange[] = [];
  for (const refId of refIds) {
    const previous = beforeByRef.get(refId);
    const current = afterByRef.get(refId);
    if (previous === current) {
      continue;
    }
    changes.push({
      kind: 'query',
      label: t('dashboard-scene.version-history-visual-diff.change-query', 'Query {{refId}}', { refId }),
      before: previous,
      after: current,
    });
  }
  return changes;
}

function countOther(before: Record<string, unknown>, after: Record<string, unknown>): number {
  const diffs = jsonDiff(before, after);
  return Object.values(diffs).reduce((total, group) => total + group.length, 0);
}

function v1Comparable(panel: Record<string, unknown>): Record<string, unknown> {
  const clone = cloneRecord(panel);
  delete clone.id;
  delete clone.gridPos;
  delete clone.title;
  delete clone.type;
  delete clone.datasource;
  delete clone.targets;
  delete clone.libraryPanel;
  const fieldConfig = isRecord(clone.fieldConfig) ? clone.fieldConfig : undefined;
  const defaults = fieldConfig && isRecord(fieldConfig.defaults) ? fieldConfig.defaults : undefined;
  if (defaults) {
    delete defaults.thresholds;
  }
  return pruneEmpty(clone);
}

function v2Comparable(element: Record<string, unknown>): Record<string, unknown> {
  const clone = cloneRecord(element);
  const spec = isRecord(clone.spec) ? clone.spec : undefined;
  if (!spec) {
    return pruneEmpty(clone);
  }
  delete spec.title;
  delete spec.id;
  const vizConfig = isRecord(spec.vizConfig) ? spec.vizConfig : undefined;
  if (vizConfig) {
    delete vizConfig.group;
  }
  const defaults = isRecord(readPath(spec, ['vizConfig', 'spec', 'fieldConfig', 'defaults']))
    ? recordAt(spec, ['vizConfig', 'spec', 'fieldConfig', 'defaults'])
    : undefined;
  if (defaults) {
    delete defaults.thresholds;
  }
  for (const query of readArray(readPath(spec, ['data', 'spec', 'queries']))) {
    if (!isRecord(query)) {
      continue;
    }
    const querySpec = recordAt(query, ['spec', 'query', 'spec']);
    if (querySpec) {
      for (const field of QUERY_TEXT_FIELDS) {
        delete querySpec[field];
      }
    }
    const dataQuery = recordAt(query, ['spec', 'query']);
    if (dataQuery) {
      delete dataQuery.datasource;
    }
  }
  return pruneEmpty(clone);
}

function normalizeQuery(target: unknown, index: number): NormalizedQuery {
  const record = isRecord(target) ? target : {};
  return {
    refId: readString(record.refId) || String(index),
    text: firstQueryText(record),
  };
}

function normalizeV2Query(query: unknown, index: number): NormalizedQuery {
  const spec = recordSpec(isRecord(query) ? query : {});
  const dataQuery = isRecord(spec.query) ? spec.query : {};
  return {
    refId: readString(spec.refId) || String(index),
    text: firstQueryText(isRecord(dataQuery.spec) ? dataQuery.spec : {}),
  };
}

function firstQueryText(record: Record<string, unknown>): string {
  for (const field of QUERY_TEXT_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return '';
}

function formatThresholds(thresholds: unknown): string {
  const steps = isRecord(thresholds) ? readArray(thresholds.steps) : [];
  return steps
    .map((step) => {
      if (!isRecord(step)) {
        return '';
      }
      const value = step.value === null || step.value === undefined ? 'Base' : String(step.value);
      const color = readString(step.color);
      return color ? `${value} (${color})` : value;
    })
    .filter(Boolean)
    .join(', ');
}

function formatDatasource(datasource: unknown): string {
  if (typeof datasource === 'string') {
    return datasource;
  }
  if (!isRecord(datasource)) {
    return '';
  }
  const uid = readString(datasource.uid);
  const type = readString(datasource.type);
  if (uid && type) {
    return `${type} (${uid})`;
  }
  return uid || readString(datasource.name) || type;
}

function datasourceFromQueries(queries: unknown[]): string {
  const names = queries
    .map((query) => {
      const dataQuery = recordSpec(query).query;
      if (!isRecord(dataQuery)) {
        return '';
      }
      const named = isRecord(dataQuery.datasource) ? readString(dataQuery.datasource.name) : '';
      return named || readString(dataQuery.group);
    })
    .filter((name) => name.length > 0);
  return [...new Set(names)].join(', ');
}

function formatPos(pos: GridPos): string {
  return `x:${pos.x} y:${pos.y} w:${pos.w} h:${pos.h}`;
}

function samePos(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function readV1GridPos(gridPos: unknown): GridPos {
  const pos = isRecord(gridPos) ? gridPos : {};
  return {
    x: numberOf(pos.x),
    y: numberOf(pos.y),
    w: positive(pos.w, 1),
    h: positive(pos.h, 1),
  };
}

function autoRowHeight(spec: Record<string, unknown>): number {
  switch (spec.rowHeightMode) {
    case 'short':
      return 4;
    case 'tall':
      return 12;
    case 'custom':
      return Math.max(1, Math.round(numberOf(spec.rowHeight) / 40) || 8);
    default:
      return 8;
  }
}

function libraryUidOf(libraryPanel: unknown): string {
  if (!isRecord(libraryPanel)) {
    return '';
  }
  return readString(libraryPanel.uid);
}

function elementName(element: unknown): string {
  return isRecord(element) ? readString(element.name) : '';
}

function dedupeKeys(panels: NormalizedPanel[]): NormalizedPanel[] {
  const seen = new Map<string, number>();
  return panels.map((panel) => {
    const count = seen.get(panel.key) ?? 0;
    seen.set(panel.key, count + 1);
    if (count === 0) {
      return panel;
    }
    return { ...panel, key: `${panel.key}-${count}` };
  });
}

function joinSection(parent: string | undefined, title: string): string | undefined {
  if (parent && title) {
    return `${parent} / ${title}`;
  }
  return title || parent;
}

function emptyLayout(): NormalizedLayout {
  return { isTabbed: false, tabs: [{ key: 'dashboard', title: '', panels: [] }] };
}

function isKind(value: unknown, kind: string): value is Record<string, unknown> {
  return isRecord(value) && value.kind === kind;
}

function recordSpec(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value.spec)) {
    return {};
  }
  return value.spec;
}

function recordAt(root: Record<string, unknown>, path: string[]): Record<string, unknown> | undefined {
  const value = readPath(root, path);
  return isRecord(value) && !Array.isArray(value) ? value : undefined;
}

function readPath(root: unknown, path: string[]): unknown {
  let current = root;
  for (const key of path) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function readArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function positive(value: unknown, fallback: number): number {
  const numeric = numberOf(value);
  return numeric > 0 ? numeric : fallback;
}

function cloneRecord(value: Record<string, unknown>): Record<string, unknown> {
  const cloned: unknown = JSON.parse(JSON.stringify(value));
  return isRecord(cloned) && !Array.isArray(cloned) ? cloned : {};
}

function pruneEmpty(value: Record<string, unknown>): Record<string, unknown> {
  const pruned = pruneValue(value);
  return isRecord(pruned) && !Array.isArray(pruned) ? pruned : {};
}

function pruneValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(pruneValue);
  }
  if (!isRecord(value)) {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const pruned = pruneValue(child);
    if (isRecord(pruned) && !Array.isArray(pruned) && Object.keys(pruned).length === 0) {
      continue;
    }
    result[key] = pruned;
  }
  return result;
}
