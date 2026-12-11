import { css } from '@emotion/css';

import { type GrafanaTheme2 } from '@grafana/data';
import { t } from '@grafana/i18n';
import { Icon, useStyles2 } from '@grafana/ui';

import { type FieldChange, type PanelDiff } from './panelDiff';

interface PanelChangeDetailsProps {
  panel: PanelDiff | null;
}

export function PanelChangeDetails({ panel }: PanelChangeDetailsProps) {
  const styles = useStyles2(getStyles);
  if (!panel) {
    return (
      <p className={styles.hint} data-testid="panel-change-details">
        {t('dashboard-scene.version-history-visual-diff.select-hint', 'Select a panel to see what changed.')}
      </p>
    );
  }

  const title = panel.after?.title || panel.before?.title || panel.key;
  return (
    <div className={styles.card} data-testid="panel-change-details">
      <h4 className={styles.heading}>{title}</h4>
      {panel.status === 'added' && (
        <p className={styles.hint}>
          {t('dashboard-scene.version-history-visual-diff.added-detail', 'This panel was added.')}
        </p>
      )}
      {panel.status === 'removed' && (
        <p className={styles.hint}>
          {t('dashboard-scene.version-history-visual-diff.removed-detail', 'This panel was removed.')}
        </p>
      )}
      {panel.status !== 'added' && panel.status !== 'removed' && panel.changes.length === 0 && (
        <p className={styles.hint}>{t('dashboard-scene.version-history-visual-diff.no-changes', 'No changes.')}</p>
      )}
      {panel.changes.length > 0 && (
        <ul className={styles.list}>
          {panel.changes.map((change) => (
            <li key={`${change.kind}-${change.label}`} className={styles.row}>
              <span className={styles.changeLabel}>{change.label}</span>
              <ChangeValue change={change} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChangeValue({ change }: { change: FieldChange }) {
  const styles = useStyles2(getStyles);
  if (change.kind === 'other') {
    return null;
  }
  const hasBefore = change.before !== undefined;
  const hasAfter = change.after !== undefined;
  return (
    <span className={styles.values}>
      {hasBefore && <span className={styles.value}>{change.before}</span>}
      {hasBefore && hasAfter && <Icon name="arrow-right" />}
      {hasAfter && <span className={styles.value}>{change.after}</span>}
    </span>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  card: css({
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(2),
    background: theme.colors.background.primary,
  }),
  heading: css({
    margin: 0,
    fontSize: theme.typography.h5.fontSize,
  }),
  hint: css({
    marginBottom: 0,
    color: theme.colors.text.secondary,
  }),
  list: css({
    listStyle: 'none',
    margin: theme.spacing(1, 0, 0),
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
  }),
  row: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: theme.spacing(1),
  }),
  changeLabel: css({
    minWidth: theme.spacing(12),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  values: css({
    display: 'inline-flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  }),
  value: css({
    backgroundColor: theme.colors.action.hover,
    borderRadius: theme.shape.radius.default,
    color: theme.colors.text.primary,
    fontSize: theme.typography.bodySmall.fontSize,
    padding: theme.spacing(0.25, 0.5),
    whiteSpace: 'pre-wrap',
  }),
});
