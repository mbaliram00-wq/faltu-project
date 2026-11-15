const FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export interface FocusLocator {
  id?: string;
  tagName: string;
  href?: string;
  name?: string;
  dataAttributes: Array<{ name: string; value: string }>;
}

export interface FormControlSnapshot {
  locator: FocusLocator;
  kind: 'input' | 'textarea' | 'select';
  value: string;
  checked?: boolean;
  selectedValues?: string[];
}

export interface ActiveControlSnapshot {
  locator: FocusLocator;
  kind: 'input' | 'textarea' | 'select';
  value: string;
  checked?: boolean;
  selectionStart?: number | null;
  selectionEnd?: number | null;
}

/** Capture a stable locator before a render replaces the current DOM tree. */
export function captureFocusLocator(
  root: HTMLElement,
  candidate: Element | null = document.activeElement,
): FocusLocator | null {
  if (!(candidate instanceof HTMLElement) || !root.contains(candidate)) return null;

  const dataAttributes = Array.from(candidate.attributes)
    .filter(({ name }) => name.startsWith('data-'))
    .map(({ name, value }) => ({ name, value }));
  const href = candidate instanceof HTMLAnchorElement ? candidate.getAttribute('href') ?? undefined : undefined;
  const name = candidate.getAttribute('name') ?? undefined;
  const id = candidate.id || undefined;

  // Do not guess which repeated control should receive focus.
  if (!id && !href && !name && dataAttributes.length === 0) return null;

  return {
    ...(id ? { id } : {}),
    tagName: candidate.tagName,
    ...(href ? { href } : {}),
    ...(name ? { name } : {}),
    dataAttributes,
  };
}

/** Resolve a captured locator within the newly rendered subtree. */
export function restoreFocusLocator(root: HTMLElement, locator: FocusLocator | null): HTMLElement | null {
  if (!locator) return null;

  if (locator.id) {
    const exactId = Array.from(root.querySelectorAll<HTMLElement>('[id]')).find(
      (candidate) => candidate.id === locator.id,
    );
    if (exactId) return exactId;
  }

  const tagName = locator.tagName.toLowerCase();
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(tagName));
  return (
    candidates.find((candidate) => {
      if (locator.href && candidate.getAttribute('href') !== locator.href) return false;
      if (locator.name && candidate.getAttribute('name') !== locator.name) return false;
      return locator.dataAttributes.every(
        ({ name, value }) => candidate.getAttribute(name) === value,
      );
    }) ?? null
  );
}

/** Capture all identified form values without changing which control owns focus. */
export function captureFormControls(root: HTMLElement): FormControlSnapshot[] {
  const controls = root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input,textarea,select',
  );
  const snapshots: FormControlSnapshot[] = [];

  for (const control of controls) {
    if (control instanceof HTMLInputElement && control.type === 'file') continue;
    const locator = captureFocusLocator(root, control);
    if (!locator) continue;

    if (control instanceof HTMLInputElement) {
      snapshots.push({
        locator,
        kind: 'input',
        value: control.value,
        ...(control.type === 'checkbox' || control.type === 'radio' ? { checked: control.checked } : {}),
      });
    } else if (control instanceof HTMLTextAreaElement) {
      snapshots.push({ locator, kind: 'textarea', value: control.value });
    } else {
      snapshots.push({
        locator,
        kind: 'select',
        value: control.value,
        ...(control.multiple ? { selectedValues: Array.from(control.selectedOptions, (option) => option.value) } : {}),
      });
    }
  }

  return snapshots;
}

/** Restore form drafts without moving focus; focus/caret are restored separately. */
export function restoreFormControls(root: HTMLElement, snapshots: FormControlSnapshot[]): void {
  for (const snapshot of snapshots) {
    const element = restoreFocusLocator(root, snapshot.locator);
    if (!element) continue;

    if (snapshot.kind === 'input' && element instanceof HTMLInputElement) {
      if (element.type !== 'file') element.value = snapshot.value;
      if (snapshot.checked !== undefined) element.checked = snapshot.checked;
    } else if (snapshot.kind === 'textarea' && element instanceof HTMLTextAreaElement) {
      element.value = snapshot.value;
    } else if (snapshot.kind === 'select' && element instanceof HTMLSelectElement) {
      if (snapshot.selectedValues) {
        for (const option of Array.from(element.options)) {
          option.selected = snapshot.selectedValues.includes(option.value);
        }
      } else {
        element.value = snapshot.value;
      }
    }
  }
}

/** Preserve a focused form control's draft when the app rebuilds its HTML. */
export function captureActiveControl(root: HTMLElement): ActiveControlSnapshot | null {
  const active = document.activeElement;
  if (!root.contains(active)) return null;

  if (active instanceof HTMLInputElement) {
    if (active.type === 'file') return null;
    const locator = captureFocusLocator(root, active);
    if (!locator) return null;
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    try {
      selectionStart = active.selectionStart;
      selectionEnd = active.selectionEnd;
    } catch {
      // Number/date inputs do not expose text selection ranges.
    }
    return {
      locator,
      kind: 'input',
      value: active.value,
      ...(active.type === 'checkbox' || active.type === 'radio' ? { checked: active.checked } : {}),
      selectionStart,
      selectionEnd,
    };
  }

  if (active instanceof HTMLTextAreaElement) {
    const locator = captureFocusLocator(root, active);
    if (!locator) return null;
    return {
      locator,
      kind: 'textarea',
      value: active.value,
      selectionStart: active.selectionStart,
      selectionEnd: active.selectionEnd,
    };
  }

  if (active instanceof HTMLSelectElement) {
    const locator = captureFocusLocator(root, active);
    if (!locator) return null;
    return { locator, kind: 'select', value: active.value };
  }

  return null;
}

/** Restore a control's draft, selection and focus after its DOM node is replaced. */
export function restoreActiveControl(root: HTMLElement, snapshot: ActiveControlSnapshot | null): boolean {
  if (!snapshot) return false;
  const element = restoreFocusLocator(root, snapshot.locator);
  if (!element) return false;

  if (snapshot.kind === 'input' && element instanceof HTMLInputElement) {
    if (element.type !== 'file') element.value = snapshot.value;
    if (snapshot.checked !== undefined) element.checked = snapshot.checked;
    if (
      snapshot.selectionStart !== null &&
      snapshot.selectionStart !== undefined &&
      snapshot.selectionEnd !== null &&
      snapshot.selectionEnd !== undefined
    ) {
      try {
        element.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
      } catch {
        // Number/date inputs do not support text selection ranges.
      }
    }
    element.focus();
    return true;
  }

  if (snapshot.kind === 'textarea' && element instanceof HTMLTextAreaElement) {
    element.value = snapshot.value;
    if (snapshot.selectionStart != null && snapshot.selectionEnd != null) {
      element.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
    }
    element.focus();
    return true;
  }

  if (snapshot.kind === 'select' && element instanceof HTMLSelectElement) {
    element.value = snapshot.value;
    element.focus();
    return true;
  }

  return false;
}

/** Keep background page content out of the accessibility/focus tree while a modal is open. */
export function setDialogBackgroundInert(root: HTMLElement, dialogOpen: boolean): void {
  const page = root.querySelector<HTMLElement>(':scope > main');
  if (!page) return;

  if (dialogOpen) {
    page.setAttribute('inert', '');
    page.setAttribute('aria-hidden', 'true');
  } else {
    page.removeAttribute('inert');
    page.removeAttribute('aria-hidden');
  }
}

/** Move focus into a newly opened dialog. */
export function focusDialog(dialog: HTMLElement): void {
  const target = dialog.querySelector<HTMLElement>('[autofocus]') ?? dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  (target ?? dialog).focus();
}

/** Enforce Escape and a contained Tab sequence for a modal dialog. */
export function handleDialogKeydown(
  dialog: HTMLElement,
  event: KeyboardEvent,
  onEscape: () => void,
): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    onEscape();
    return;
  }
  if (event.key !== 'Tab') return;

  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  if (focusable.length === 0) {
    event.preventDefault();
    dialog.focus();
    return;
  }

  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  const active = document.activeElement;
  const outside = !(active instanceof Node) || !dialog.contains(active);

  if (event.shiftKey && (active === first || outside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault();
    first.focus();
  }
}
