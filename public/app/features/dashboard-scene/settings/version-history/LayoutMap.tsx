import { css, cx } from '@emotion/css';

import { type GrafanaTheme2 } from '@grafana/data';
import { t } from '@grafana/i18n';
import { useStyles2 } from '@grafana/ui';

import { type PanelDiff, type PanelStatus } from './panelDiff';

const GRID_COLUMNS = 24;
const ROW_HEIGHT = 28;

interface LayoutMapProps {
  label: string;
  panels: PanelDiff[];
  side: 'before' | 'after';
  selectedKey: string | null;
  onSelect: (key: string) => void;
}

export function LayoutMap({ label, panels, side, selectedKey, onSelect }: LayoutMapProps) {
  const styles = useStyles2(getStyles);
  const visible = panels.flatMap((panel) => {
    const source = side === 'before' ? panel.before : panel.after;
    if (!source || (side === 'before' ? panel.status === 'added' : panel.status === 'removed')) {
      return [];
    }
    return [{ panel, source }];
  });
  const rows = visible.reduce((max, item) => Math.max(max, item.source.gridPos.y + item.source.gridPos.h), 1);

  return (
    <div className={styles.column} data-testid={`layout-map-${side}`}>
      <div className={styles.label}>{label}</div>
      {visible.length === 0 ? (
        <div className={styles.empty}>{t('dashboard-scene.version-history-visual-diff.no-panels', 'No panels')}</div>
      ) : (
        <div className={styles.viewport}>
          <div className={styles.grid} style={{ height: rows * ROW_HEIGHT }}>
            {visible.map(({ panel, source }) => {
              const { gridPos } = source;
              const selected = panel.key === selectedKey;
              return (
                <button
                  key={panel.key}
                  type="button"
                  className={cx(
                    styles.panel,
                    styles[panel.status],
                    panel.moved && styles.moved,
                    selected && styles.selected
                  )}
                  style={{
                    left: `calc(${(gridPos.x / GRID_COLUMNS) * 100}% + 2px)`,
                    width: `calc(${(gridPos.w / GRID_COLUMNS) * 100}% - 4px)`,
                    top: gridPos.y * ROW_HEIGHT + 2,
                    height: Math.max(gridPos.h * ROW_HEIGHT - 4, 20),
                  }}
                  aria-pressed={selected}
                  aria-label={panelLabel(source.title, panel)}
                  data-testid={`panel-box-${side}-${panel.key}`}
                  onClick={() => onSelect(panel.key)}
                >
                  <span className={styles.title}>{source.title || panel.key}</span>
                  <span className={styles.meta}>
                    {source.section ? `${source.section} · ` : ''}
                    {source.type}
                  </span>
                  {badgeFor(panel) && <span className={styles.badge}>{badgeFor(panel)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function panelLabel(title: string, panel: PanelDiff): string {
  const status = statusText(panel.status);
  return panel.moved ? `${title}, ${status}, ${movedText()}` : `${title}, ${status}`;
}

function badgeFor(panel: PanelDiff): string | null {
  if (panel.status === 'unchanged' && !panel.moved) {
    return null;
  }
  if (panel.status === 'unchanged' && panel.moved) {
    return movedText();
  }
  return statusText(panel.status);
}

function statusText(status: PanelStatus): string {
  switch (status) {
    case 'added':
      return t('dashboard-scene.version-history-visual-diff.status-added', 'Added');
    case 'removed':
      return t('dashboard-scene.version-history-visual-diff.status-removed', 'Removed');
    case 'changed':
      return t('dashboard-scene.version-history-visual-diff.status-changed', 'Changed');
    default:
      return t('dashboard-scene.version-history-visual-diff.status-unchanged', 'Unchanged');
  }
}

function movedText(): string {
  return t('dashboard-scene.version-history-visual-diff.status-moved', 'Moved');
}

const getStyles = (theme: GrafanaTheme2) => ({
  column: css({
    flex: 1,
    minWidth: 280,
  }),
  label: css({
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    marginBottom: theme.spacing(1),
  }),
  empty: css({
    color: theme.colors.text.secondary,
    border: `1px dashed ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(2),
  }),
  viewport: css({
    maxHeight: 520,
    overflow: 'auto',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
  }),
  grid: css({
    position: 'relative',
  }),
  panel: css({
    position: 'absolute',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.5, 1),
    overflow: 'hidden',
    textAlign: 'left',
    borderRadius: theme.shape.radius.default,
    border: `1px solid ${theme.colors.border.medium}`,
    background: theme.colors.background.primary,
    color: theme.colors.text.primary,
    cursor: 'pointer',
  }),
  title: css({
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  meta: css({
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  badge: css({
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  added: css({
    borderColor: theme.colors.success.border,
    background: theme.colors.success.transparent,
  }),
  removed: css({
    borderColor: theme.colors.error.border,
    background: theme.colors.error.transparent,
  }),
  changed: css({
    borderColor: theme.colors.warning.border,
    background: theme.colors.warning.transparent,
  }),
  unchanged: css({}),
  moved: css({
    borderStyle: 'dashed',
  }),
  selected: css({
    outline: `2px solid ${theme.colors.primary.border}`,
    outlineOffset: -2,
  }),
});
