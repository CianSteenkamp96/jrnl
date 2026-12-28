// Keeps the place where the person is writing in sight, above the keyboard.

const MARGIN = 12;

/** Where the cursor is inside the whole text of the field: from the top of its content, in pixels. */
function cursorIn(field: HTMLTextAreaElement): { top: number; height: number } {
  const style = getComputedStyle(field);
  const copy = document.createElement('div');
  for (const name of ['font', 'letterSpacing', 'lineHeight', 'padding', 'tabSize', 'textIndent'] as const) {
    copy.style[name] = style[name];
  }
  Object.assign(copy.style, {
    position: 'absolute',
    visibility: 'hidden',
    width: `${field.clientWidth}px`,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  });
  const cursor = document.createElement('span');
  cursor.textContent = '\u200b';
  copy.append(field.value.slice(0, field.selectionEnd), cursor, field.value.slice(field.selectionEnd));
  document.body.append(copy);
  const place = { top: cursor.offsetTop, height: cursor.offsetHeight };
  copy.remove();
  return place;
}

/** How far to scroll so that the part from `top` to `bottom` is between `from` and `to`; 0 when it is already. */
const shift = (top: number, bottom: number, from: number, to: number) =>
  bottom > to ? Math.min(bottom - to, top - from) : top < from ? top - from : 0;

/** Scroll no more than needed to have the cursor in sight. */
export function showCursor(field: Element | null) {
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) return;
  const box = field.getBoundingClientRect();
  let { top, bottom } = box;
  if (field instanceof HTMLTextAreaElement) {
    const at = cursorIn(field);
    field.scrollTop += shift(
      at.top - MARGIN,
      at.top + at.height + MARGIN,
      field.scrollTop,
      field.scrollTop + field.clientHeight,
    );
    top = box.top + field.clientTop + at.top - field.scrollTop;
    bottom = top + at.height;
  }
  const page = field.closest('.body');
  if (!page) return;
  const view = page.getBoundingClientRect();
  page.scrollTop += shift(top - MARGIN, bottom + MARGIN, view.top, view.bottom);
}

/** Call once. Makes room for the keyboard when it slides up, and keeps the cursor in sight. */
export function followKeyboard(root: HTMLElement) {
  const view = window.visualViewport;
  const fit = () => {
    // Some versions of the web view get smaller, others only say that a part is covered.
    const covered = view && view.scale === 1 ? Math.max(0, window.innerHeight - view.height) : 0;
    root.style.height = covered > 1 ? `calc(100% - ${covered}px)` : '';
    if (covered > 1) window.scrollTo(0, 0);
    showCursor(document.activeElement);
  };
  window.addEventListener('resize', fit);
  view?.addEventListener('resize', fit);
}
