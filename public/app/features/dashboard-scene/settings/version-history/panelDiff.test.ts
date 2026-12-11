import { diffPanels, normalizeLayout } from './panelDiff';

describe('normalizeLayout', () => {
  it('reads a flat v1 dashboard, including panels that follow a row', () => {
    const layout = normalizeLayout({
      title: 'Demo',
      panels: [
        { id: 1, type: 'row', title: 'Traffic', gridPos: { x: 0, y: 0, w: 24, h: 1 }, panels: [] },
        v1Panel({ id: 2, title: 'Requests', y: 1 }),
        {
          id: 3,
          type: 'row',
          title: 'Database',
          collapsed: true,
          gridPos: { x: 0, y: 9, w: 24, h: 1 },
          panels: [v1Panel({ id: 4, title: 'QPS', y: 0 })],
        },
      ],
    });

    expect(layout.isTabbed).toBe(false);
    expect(layout.tabs).toHaveLength(1);
    expect(layout.tabs[0].panels.map((panel) => [panel.key, panel.title, panel.section])).toEqual([
      ['2', 'Requests', 'Traffic'],
      ['4', 'QPS', 'Database'],
    ]);
  });

  it('keys a v1 library panel by its library uid', () => {
    const layout = normalizeLayout({
      panels: [
        {
          id: 9,
          title: 'Shared',
          type: 'stat',
          gridPos: { x: 0, y: 0, w: 6, h: 4 },
          libraryPanel: { uid: 'lib-1', name: 'Shared' },
        },
      ],
    });

    expect(layout.tabs[0].panels[0].key).toBe('lib-1');
    expect(layout.tabs[0].panels[0].type).toBe('stat');
  });

  it('places v2 grid and auto-grid panels from the layout', () => {
    const grid = normalizeLayout(
      v2Dashboard({
        elements: { 'panel-1': v2Panel('Requests') },
        layout: gridLayout([{ name: 'panel-1', x: 3, y: 2, width: 8, height: 5 }]),
      })
    );
    expect(grid.tabs[0].panels[0].gridPos).toEqual({ x: 3, y: 2, w: 8, h: 5 });

    const auto = normalizeLayout(
      v2Dashboard({
        elements: {
          a: v2Panel('A'),
          b: v2Panel('B'),
          c: v2Panel('C'),
          d: v2Panel('D'),
        },
        layout: {
          kind: 'AutoGridLayout',
          spec: {
            maxColumnCount: 2,
            columnWidthMode: 'standard',
            rowHeightMode: 'standard',
            items: ['a', 'b', 'c', 'd'].map((name) => autoItem(name)),
          },
        },
      })
    );
    expect(auto.tabs[0].panels.map((panel) => [panel.key, panel.gridPos])).toEqual([
      ['a', { x: 0, y: 0, w: 12, h: 8 }],
      ['b', { x: 12, y: 0, w: 12, h: 8 }],
      ['c', { x: 0, y: 8, w: 12, h: 8 }],
      ['d', { x: 12, y: 8, w: 12, h: 8 }],
    ]);
  });

  it('stacks v2 rows and flattens nested tabs into sections without overlapping', () => {
    const layout = normalizeLayout(
      v2Dashboard({
        elements: {
          one: v2Panel('One'),
          two: v2Panel('Two'),
        },
        layout: {
          kind: 'RowsLayout',
          spec: {
            rows: [
              {
                kind: 'RowsLayoutRow',
                spec: {
                  title: 'Main',
                  layout: {
                    kind: 'TabsLayout',
                    spec: {
                      tabs: [
                        tab('One', gridLayout([{ name: 'one', x: 0, y: 0, width: 12, height: 2 }])),
                        tab('Two', gridLayout([{ name: 'two', x: 0, y: 0, width: 12, height: 2 }])),
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      })
    );

    expect(layout.isTabbed).toBe(false);
    expect(layout.tabs[0].panels.map((panel) => [panel.section, panel.gridPos.y])).toEqual([
      ['Main / One', 1],
      ['Main / Two', 3],
    ]);
  });

  it('keeps a top-level v2 tab layout as one tab at a time', () => {
    const layout = normalizeLayout(tabbedDashboard());
    expect(layout.isTabbed).toBe(true);
    expect(layout.tabs.map((tabLayout) => tabLayout.title)).toEqual(['Overview', 'Details']);
    expect(layout.tabs[0].panels.map((panel) => panel.key)).toEqual(['cpu']);
    expect(layout.tabs[1].panels.map((panel) => panel.key)).toEqual(['disk']);
  });
});

describe('diffPanels', () => {
  it('marks added, removed, unchanged, and moved panels', () => {
    const base = {
      panels: [
        v1Panel({ id: 1, title: 'Stable' }),
        v1Panel({ id: 2, title: 'Gone' }),
        v1Panel({ id: 3, title: 'Moved', x: 0 }),
      ],
    };
    const next = {
      panels: [
        v1Panel({ id: 1, title: 'Stable' }),
        v1Panel({ id: 3, title: 'Moved', x: 12 }),
        v1Panel({ id: 4, title: 'New' }),
      ],
    };

    const panels = diffPanels(base, next).tabs[0].panels;
    expect(statusOf(panels, '1')).toEqual({ status: 'unchanged', moved: false });
    expect(statusOf(panels, '2')).toEqual({ status: 'removed', moved: false });
    expect(statusOf(panels, '3')).toEqual({ status: 'unchanged', moved: true });
    expect(statusOf(panels, '4')).toEqual({ status: 'added', moved: false });
    expect(panels.find((panel) => panel.key === '3')?.changes.map((change) => change.kind)).toEqual(['position']);
  });

  it('describes title, visualization, query, and threshold changes as text', () => {
    const base = {
      panels: [
        v1Panel({
          id: 1,
          title: 'Requests',
          type: 'timeseries',
          expr: 'rate(requests[5m])',
          thresholds: [
            { value: null, color: 'green' },
            { value: 80, color: 'red' },
          ],
        }),
      ],
    };
    const next = {
      panels: [
        v1Panel({
          id: 1,
          title: 'Errors',
          type: 'stat',
          expr: 'rate(errors[5m])',
          thresholds: [
            { value: null, color: 'green' },
            { value: 90, color: 'orange' },
          ],
          description: 'Look here',
        }),
      ],
    };

    const change = diffPanels(base, next).tabs[0].panels[0];
    expect(change.status).toBe('changed');
    expect(change.changes).toEqual([
      { kind: 'title', label: 'Title', before: 'Requests', after: 'Errors' },
      { kind: 'type', label: 'Visualization', before: 'timeseries', after: 'stat' },
      { kind: 'query', label: 'Query A', before: 'rate(requests[5m])', after: 'rate(errors[5m])' },
      {
        kind: 'thresholds',
        label: 'Thresholds',
        before: 'Base (green), 80 (red)',
        after: 'Base (green), 90 (orange)',
      },
      { kind: 'other', label: '1 other option changed' },
    ]);
  });

  it('lists a query that was added or removed by refId', () => {
    const base = { panels: [v1Panel({ id: 1, expr: 'up' })] };
    const next = {
      panels: [
        {
          ...v1Panel({ id: 1, expr: 'up' }),
          targets: [
            { refId: 'A', expr: 'up' },
            { refId: 'B', rawSql: 'select 1' },
          ],
        },
      ],
    };

    expect(diffPanels(base, next).tabs[0].panels[0].changes).toEqual([
      { kind: 'query', label: 'Query B', before: undefined, after: 'select 1' },
    ]);
  });

  it('matches v2 tabs by title and treats an inserted tab as added', () => {
    const base = tabbedDashboard();
    const next = tabbedDashboard({
      extraTab: tab('Alerts', gridLayout([{ name: 'alerts', x: 0, y: 0, width: 24, height: 8 }])),
      elements: { alerts: v2Panel('Alerts') },
    });

    const diff = diffPanels(base, next);
    expect(diff.showTabs).toBe(true);
    expect(diff.tabs.map((item) => item.title)).toEqual(['Overview', 'Alerts', 'Details']);
    expect(diff.tabs[0].panels[0].status).toBe('unchanged');
    expect(diff.tabs[1].panels.map((panel) => panel.status)).toEqual(['added']);
    expect(diff.tabs[2].panels[0].status).toBe('unchanged');
  });

  it('pairs a renamed tab by index when the title no longer matches', () => {
    const base = v2Dashboard({
      elements: { cpu: v2Panel('CPU') },
      layout: {
        kind: 'TabsLayout',
        spec: { tabs: [tab('Overview', gridLayout([{ name: 'cpu', x: 0, y: 0, width: 12, height: 8 }]))] },
      },
    });
    const next = v2Dashboard({
      elements: { cpu: v2Panel('CPU usage') },
      layout: {
        kind: 'TabsLayout',
        spec: { tabs: [tab('Summary', gridLayout([{ name: 'cpu', x: 0, y: 0, width: 12, height: 8 }]))] },
      },
    });

    const diff = diffPanels(base, next);
    expect(diff.tabs).toHaveLength(1);
    expect(diff.tabs[0].title).toBe('Summary');
    expect(diff.tabs[0].panels[0]).toMatchObject({
      status: 'changed',
      changes: [{ kind: 'title', label: 'Title', before: 'CPU', after: 'CPU usage' }],
    });
  });

  it('reads a v2 query, visualization, and threshold change', () => {
    const base = v2Dashboard({
      elements: { cpu: v2Panel('CPU', { group: 'timeseries', expr: 'up', steps: [{ value: null, color: 'green' }] }) },
      layout: gridLayout([{ name: 'cpu', x: 0, y: 0, width: 12, height: 8 }]),
    });
    const next = v2Dashboard({
      elements: {
        cpu: v2Panel('CPU', { group: 'stat', expr: 'up{job="a"}', steps: [{ value: 80, color: 'red' }] }),
      },
      layout: gridLayout([{ name: 'cpu', x: 0, y: 0, width: 12, height: 8 }]),
    });

    expect(diffPanels(base, next).tabs[0].panels[0].changes).toEqual([
      { kind: 'type', label: 'Visualization', before: 'timeseries', after: 'stat' },
      { kind: 'query', label: 'Query A', before: 'up', after: 'up{job="a"}' },
      { kind: 'thresholds', label: 'Thresholds', before: 'Base (green)', after: '80 (red)' },
    ]);
  });
});

function statusOf(panels: ReturnType<typeof diffPanels>['tabs'][number]['panels'], key: string) {
  const panel = panels.find((item) => item.key === key);
  return { status: panel?.status, moved: panel?.moved };
}

function v1Panel({
  id,
  title = 'Panel',
  type = 'timeseries',
  x = 0,
  y = 0,
  expr = 'up',
  thresholds,
  description,
}: {
  id: number;
  title?: string;
  type?: string;
  x?: number;
  y?: number;
  expr?: string;
  thresholds?: Array<{ value: number | null; color: string }>;
  description?: string;
}) {
  return {
    id,
    title,
    type,
    datasource: { type: 'prometheus', uid: 'prom' },
    description,
    gridPos: { x, y, w: 12, h: 8 },
    targets: [{ refId: 'A', expr }],
    fieldConfig: {
      defaults: {
        thresholds: {
          mode: 'absolute',
          steps: thresholds ?? [
            { value: null, color: 'green' },
            { value: 80, color: 'red' },
          ],
        },
      },
      overrides: [],
    },
  };
}

function v2Panel(
  title: string,
  options: {
    group?: string;
    expr?: string;
    steps?: Array<{ value: number | null; color: string }>;
  } = {}
) {
  return {
    kind: 'Panel',
    spec: {
      id: 1,
      title,
      description: '',
      links: [],
      data: {
        kind: 'QueryGroup',
        spec: {
          queries: [
            {
              kind: 'PanelQuery',
              spec: {
                query: {
                  kind: 'DataQuery',
                  group: 'prometheus',
                  version: 'v0',
                  datasource: { name: 'prom' },
                  spec: { expr: options.expr ?? 'up' },
                },
                refId: 'A',
                hidden: false,
              },
            },
          ],
          transformations: [],
          queryOptions: {},
        },
      },
      vizConfig: {
        kind: 'VizConfig',
        group: options.group ?? 'timeseries',
        version: '1',
        spec: {
          options: {},
          fieldConfig: {
            defaults: {
              thresholds: {
                mode: 'absolute',
                steps: options.steps ?? [
                  { value: null, color: 'green' },
                  { value: 80, color: 'red' },
                ],
              },
            },
            overrides: [],
          },
        },
      },
    },
  };
}

function v2Dashboard(spec: { elements: Record<string, unknown>; layout: unknown }) {
  return { title: 'Demo', elements: spec.elements, layout: spec.layout };
}

function gridLayout(items: Array<{ name: string; x: number; y: number; width: number; height: number }>) {
  return {
    kind: 'GridLayout',
    spec: {
      items: items.map((item) => ({
        kind: 'GridLayoutItem',
        spec: {
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          element: { kind: 'ElementReference', name: item.name },
        },
      })),
    },
  };
}

function autoItem(name: string) {
  return {
    kind: 'AutoGridLayoutItem',
    spec: { element: { kind: 'ElementReference', name } },
  };
}

function tab(title: string, layout: unknown) {
  return { kind: 'TabsLayoutTab', spec: { title, layout } };
}

function tabbedDashboard(options?: { extraTab?: ReturnType<typeof tab>; elements?: Record<string, unknown> }) {
  const tabs = [
    tab('Overview', gridLayout([{ name: 'cpu', x: 0, y: 0, width: 12, height: 8 }])),
    tab('Details', gridLayout([{ name: 'disk', x: 0, y: 0, width: 12, height: 8 }])),
  ];
  if (options?.extraTab) {
    tabs.splice(1, 0, options.extraTab);
  }
  return v2Dashboard({
    elements: {
      cpu: v2Panel('CPU'),
      disk: v2Panel('Disk'),
      ...options?.elements,
    },
    layout: { kind: 'TabsLayout', spec: { tabs } },
  });
}
