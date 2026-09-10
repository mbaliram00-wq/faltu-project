/**
 * Dialog / sheet view-model. Skill requires:
 *   - Focus management on dialog open
 *   - Trap focus inside dialog when open
 *   - aria-modal=true
 *   - aria-labelledby= title id
 *   - aria-describedby= body id
 * The consumer implements the focus-trap; this module owns the attrs + ids.
 */

export interface DialogAction {
  label: string;
  kind: 'primary' | 'secondary' | 'destructive';
}

export interface DialogView {
  titleId: string;
  bodyId: string;
  title: string;
  body: string;
  actions: readonly DialogAction[];
  /** Stable live-region copy. */
  statusText: string;
  /** Consumer must trap focus while this is true. */
  modal: true;
  /** Default focus target; consumer moves focus here on open. */
  defaultFocusId: string | null;
}

const MAX_ACTIONS = 2;

export function dialog(opts: {
  id: string;
  title: string;
  body: string;
  actions: readonly DialogAction[];
  defaultFocus?: 'primary' | 'secondary' | 'destructive' | 'close';
}): DialogView {
  if (opts.title.length === 0) throw new Error('Dialog title cannot be empty');
  if (opts.actions.length === 0) throw new Error('Dialog needs at least one action');
  if (opts.actions.length > MAX_ACTIONS) throw new Error(`Dialog supports at most ${MAX_ACTIONS} actions`);
  const primary = opts.actions.find((a) => a.kind === 'primary') ?? opts.actions[0]!;
  const focusId =
    opts.defaultFocus === 'close' ? 'dlg-close' :
    opts.defaultFocus ? `dlg-${opts.defaultFocus}` : `dlg-${primary.kind}`;
  return {
    titleId: `${opts.id}-title`,
    bodyId: `${opts.id}-body`,
    title: opts.title,
    body: opts.body,
    actions: opts.actions,
    statusText: `Dialog: ${opts.title}`,
    modal: true,
    defaultFocusId: focusId,
  };
}
