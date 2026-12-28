type Child = Node | string | null | undefined | false | Child[];
type Handlers = { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
type Props = { on?: Handlers } & Record<string, unknown>;

const flatten = (child: Child): (Node | string)[] =>
  Array.isArray(child) ? child.flatMap(flatten) : child ? [child] : [];

/** Make an element. Strings become text, never markup, so what people write cannot break the page. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { on, ...attributes } = props;
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    if (name === 'value' || name === 'checked') Object.assign(el, { [name]: value });
    else el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const [name, fn] of Object.entries(on ?? {})) el.addEventListener(name, fn as EventListener);
  el.append(...flatten(children));
  return el;
}

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  plus: 'M12 5v14M5 12h14',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3',
  stop: 'M7 7h10v10H7z',
  ask: 'M4 5h16v11h-9l-5 4v-4H4z',
  send: 'M5 12h14M13 6l6 6-6 6',
  pen: 'M4 20l1-4L16 5l3 3L8 19z',
  color: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11',
  bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};
export type Icon = keyof typeof PATHS;

export function icon(name: Icon): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export const iconButton = (name: Icon, label: string, click: () => void) =>
  h('button', { type: 'button', class: 'icon', 'aria-label': label, on: { click } }, icon(name));
export const button = (label: Child, click: () => void, props: Props = {}) =>
  h('button', { type: 'button', ...props, on: { click } }, label);

const HOLD_AFTER = 500;
const STILL = 10; // how far a finger that holds may move, in pixels

/** Let a button do something else when it is pressed and held. */
export function onHold(el: HTMLButtonElement, held: () => void) {
  let timer = 0;
  let from = { x: 0, y: 0 };
  const cancel = () => clearTimeout(timer);
  el.addEventListener('pointerdown', (e) => {
    cancel();
    if (!e.isPrimary || e.button !== 0) return;
    from = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(() => {
      if (!el.isConnected) return;
      ignoreRelease();
      held();
    }, HOLD_AFTER);
  });
  el.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > STILL) cancel();
  });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(end, cancel);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

/** Letting go after holding can still count as a tap, on whatever is under the finger by then. */
function ignoreRelease() {
  const ignore = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const stop = () => window.removeEventListener('click', ignore, true);
  window.addEventListener('click', ignore, true);
  window.addEventListener('pointerdown', stop, { capture: true, once: true });
  for (const end of ['pointerup', 'pointercancel'])
    window.addEventListener(end, () => setTimeout(stop, 300), { capture: true, once: true });
}

/** One choice out of a few, as a row of words. */
export const choices = <T extends string>(
  label: string,
  options: readonly (readonly [T, string])[],
  current: T,
  pick: (value: T) => void,
  look: (value: T, name: string) => Child = (_, name) => name,
) => {
  const group = `g${Math.random().toString(36).slice(2)}`;
  return h(
    'div',
    { class: 'choices', role: 'radiogroup', 'aria-label': label },
    options.map(([value, name]) =>
      h(
        'label',
        { class: `c-${value}` },
        h('input', {
          type: 'radio',
          name: group,
          checked: value === current,
          'aria-label': name,
          on: { change: () => pick(value) },
        }),
        look(value, name),
      ),
    ),
  );
};
