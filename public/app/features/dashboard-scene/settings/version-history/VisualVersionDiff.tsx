import { css } from '@emotion/css';
import { useMemo, useState } from 'react';

import { type GrafanaTheme2 } from '@grafana/data';
import { t } from '@grafana/i18n';
import { Stack, Tab, TabsBar, useStyles2 } from '@grafana/ui';

import { LayoutMap } from './LayoutMap';
import { PanelChangeDetails } from './PanelChangeDetails';
import { diffPanels, type PanelDiff } from './panelDiff';

interface VisualVersionDiffProps {
  lhs: object;
  rhs: object;
  baseVersion: number;
  newVersion: number;
}

export function VisualVersionDiff({ lhs, rhs, baseVersion, newVersion }: VisualVersionDiffProps) {
  const diff = useMemo(() => diffPanels(lhs, rhs), [lhs, rhs]);
  const [tabKey, setTabKey] = useState(diff.tabs[0]?.key ?? '');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const styles = useStyles2(getStyles);

  const tab = diff.tabs.find((item) => item.key === tabKey) ?? diff.tabs[0];
  const panels = tab?.panels ?? [];
  const selected = panels.find((panel) => panel.key === selectedKey) ?? null;

  return (
    <div className={styles.container} data-testid="visual-version-diff">
      <Legend panels={panels} />
      {diff.showTabs && diff.tabs.length > 0 && (
        <TabsBar aria-label={t('dashboard-scene.version-history-visual-diff.tabs-aria', 'Dashboard tabs')}>
          {diff.tabs.map((item) => (
            <Tab
              key={item.key}
              label={item.title}
              active={item.key === tab?.key}
              onChangeTab={() => {
                setTabKey(item.key);
                setSelectedKey(null);
              }}
            />
          ))}
        </TabsBar>
      )}
      <Stack direction="row" gap={2} wrap="wrap" alignItems="flex-start">
        <LayoutMap
          label={versionLabel(baseVersion)}
          panels={panels}
          side="before"
          selectedKey={selected?.key ?? null}
          onSelect={setSelectedKey}
        />
        <LayoutMap
          label={versionLabel(newVersion)}
          panels={panels}
          side="after"
          selectedKey={selected?.key ?? null}
          onSelect={setSelectedKey}
        />
      </Stack>
      <PanelChangeDetails panel={selected} />
    </div>
  );
}

function versionLabel(version: number): string {
  return t('dashboard-scene.version-history-visual-diff.version-label', 'Version {{version}}', { version });
}

function Legend({ panels }: { panels: PanelDiff[] }) {
  const styles = useStyles2(getStyles);
  const counts = {
    added: panels.filter((panel) => panel.status === 'added').length,
    removed: panels.filter((panel) => panel.status === 'removed').length,
    changed: panels.filter((panel) => panel.status === 'changed').length,
    moved: panels.filter((panel) => panel.moved).length,
    unchanged: panels.filter((panel) => panel.status === 'unchanged').length,
  };

  return (
    <ul className={styles.legend}>
      <li className={styles.added}>
        {t('dashboard-scene.version-history-visual-diff.legend-added', '', {
          count: counts.added,
          defaultValue_one: '{{count}} added',
          defaultValue_other: '{{count}} added',
        })}
      </li>
      <li className={styles.removed}>
        {t('dashboard-scene.version-history-visual-diff.legend-removed', '', {
          count: counts.removed,
          defaultValue_one: '{{count}} removed',
          defaultValue_other: '{{count}} removed',
        })}
      </li>
      <li className={styles.changed}>
        {t('dashboard-scene.version-history-visual-diff.legend-changed', '', {
          count: counts.changed,
          defaultValue_one: '{{count}} changed',
          defaultValue_other: '{{count}} changed',
        })}
      </li>
      <li className={styles.moved}>
        {t('dashboard-scene.version-history-visual-diff.legend-moved', '', {
          count: counts.moved,
          defaultValue_one: '{{count}} moved',
          defaultValue_other: '{{count}} moved',
        })}
      </li>
      <li>
        {t('dashboard-scene.version-history-visual-diff.legend-unchanged', '', {
          count: counts.unchanged,
          defaultValue_one: '{{count}} unchanged',
          defaultValue_other: '{{count}} unchanged',
        })}
      </li>
    </ul>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
  }),
  legend: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    listStyle: 'none',
    margin: 0,
    padding: 0,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  added: css({ color: theme.colors.success.text }),
  removed: css({ color: theme.colors.error.text }),
  changed: css({ color: theme.colors.warning.text }),
  moved: css({
    textDecoration: 'underline dashed',
    textUnderlineOffset: theme.spacing(0.5),
  }),
});
