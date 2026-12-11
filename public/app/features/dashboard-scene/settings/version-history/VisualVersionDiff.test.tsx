import { fireEvent, render as RTLRender, screen } from '@testing-library/react';
import { type ReactElement } from 'react';
import { TestProvider } from 'test/helpers/TestProvider';

import { VisualVersionDiff } from './VisualVersionDiff';

function render(component: ReactElement) {
  return RTLRender(<TestProvider>{component}</TestProvider>);
}

describe('VisualVersionDiff', () => {
  it('shows legend counts for the panels on screen', () => {
    render(
      <VisualVersionDiff
        baseVersion={2}
        newVersion={5}
        lhs={{
          panels: [
            panel({ id: 1, title: 'Stable' }),
            panel({ id: 2, title: 'Gone' }),
            panel({ id: 3, title: 'Moved', x: 0 }),
            panel({ id: 5, title: 'Requests' }),
          ],
        }}
        rhs={{
          panels: [
            panel({ id: 1, title: 'Stable' }),
            panel({ id: 3, title: 'Moved', x: 12 }),
            panel({ id: 4, title: 'New' }),
            panel({ id: 5, title: 'Errors', expr: 'errors' }),
          ],
        }}
      />
    );

    expect(screen.getByText('1 added')).toBeInTheDocument();
    expect(screen.getByText('1 removed')).toBeInTheDocument();
    expect(screen.getByText('1 changed')).toBeInTheDocument();
    expect(screen.getByText('1 moved')).toBeInTheDocument();
    expect(screen.getByText('2 unchanged')).toBeInTheDocument();
  });

  it('shows one tab at a time and switches with the tab picker', () => {
    const dashboard = tabbed();
    render(<VisualVersionDiff baseVersion={1} newVersion={2} lhs={dashboard} rhs={dashboard} />);

    expect(screen.getAllByText('CPU').length).toBeGreaterThan(0);
    expect(screen.queryByText('Disk')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));

    expect(screen.queryByText('CPU')).not.toBeInTheDocument();
    expect(screen.getAllByText('Disk').length).toBeGreaterThan(0);
  });

  it('shows readable before and after values when a changed panel is clicked', () => {
    render(
      <VisualVersionDiff
        baseVersion={3}
        newVersion={4}
        lhs={{ panels: [panel({ id: 1, title: 'Requests', expr: 'rate(requests[5m])' })] }}
        rhs={{ panels: [panel({ id: 1, title: 'Errors', expr: 'rate(errors[5m])' })] }}
      />
    );

    fireEvent.click(screen.getByTestId('panel-box-after-1'));

    const details = screen.getByTestId('panel-change-details');
    expect(details).toHaveTextContent('Title');
    expect(details).toHaveTextContent('Requests');
    expect(details).toHaveTextContent('Errors');
    expect(details).toHaveTextContent('Query A');
    expect(details).toHaveTextContent('rate(requests[5m])');
    expect(details).toHaveTextContent('rate(errors[5m])');
  });
});

function panel({ id, title, x = 0, expr = 'up' }: { id: number; title: string; x?: number; expr?: string }) {
  return {
    id,
    title,
    type: 'timeseries',
    gridPos: { x, y: 0, w: 12, h: 8 },
    targets: [{ refId: 'A', expr }],
  };
}

function tabbed() {
  return {
    elements: {
      cpu: {
        kind: 'Panel',
        spec: {
          id: 1,
          title: 'CPU',
          description: '',
          links: [],
          data: { kind: 'QueryGroup', spec: { queries: [], transformations: [], queryOptions: {} } },
          vizConfig: {
            kind: 'VizConfig',
            group: 'timeseries',
            version: '1',
            spec: { options: {}, fieldConfig: { defaults: {}, overrides: [] } },
          },
        },
      },
      disk: {
        kind: 'Panel',
        spec: {
          id: 2,
          title: 'Disk',
          description: '',
          links: [],
          data: { kind: 'QueryGroup', spec: { queries: [], transformations: [], queryOptions: {} } },
          vizConfig: {
            kind: 'VizConfig',
            group: 'timeseries',
            version: '1',
            spec: { options: {}, fieldConfig: { defaults: {}, overrides: [] } },
          },
        },
      },
    },
    layout: {
      kind: 'TabsLayout',
      spec: {
        tabs: [
          {
            kind: 'TabsLayoutTab',
            spec: {
              title: 'Overview',
              layout: {
                kind: 'GridLayout',
                spec: {
                  items: [
                    {
                      kind: 'GridLayoutItem',
                      spec: { x: 0, y: 0, width: 12, height: 8, element: { kind: 'ElementReference', name: 'cpu' } },
                    },
                  ],
                },
              },
            },
          },
          {
            kind: 'TabsLayoutTab',
            spec: {
              title: 'Details',
              layout: {
                kind: 'GridLayout',
                spec: {
                  items: [
                    {
                      kind: 'GridLayoutItem',
                      spec: { x: 0, y: 0, width: 12, height: 8, element: { kind: 'ElementReference', name: 'disk' } },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}
