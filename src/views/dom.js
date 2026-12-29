// Small DOM helpers. All text goes in as text nodes, never as markup.

const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'testid') node.dataset.testid = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'checked' || key === 'selected' || key === 'value' || key === 'disabled') node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  add(node, children);
  return node;
}

function add(node, children) {
  for (const child of children) {
    if (Array.isArray(child)) add(node, child);
    else if (child !== null && child !== undefined && child !== false && child !== '') node.append(child);
  }
}

const PATHS = {
  alert: ['M12 3 2.5 20h19L12 3Z', 'M12 10v4.5', 'M12 17.2v.3'],
  question: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 2', 'M12 16.8v.3'],
  check: ['m4.5 12.8 5 5L19.5 7'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7.2V12l3.2 2'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  equals: ['M5 9h14', 'M5 15h14'],
  arrow: ['M4 12h15', 'm13 6 6 6-6 6'],
  back: ['M20 12H5', 'm11 6-6 6 6 6'],
  undo: ['M8.5 5 4 9.5 8.5 14', 'M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3'],
  cross: ['m6 6 12 12', 'M18 6 6 18'],
  kitchen: ['M4 10h13v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-5Z', 'M17 12h4.5', 'M8 3.5v3', 'M13 3.5v3'],
  floor: ['M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20c.4-3.6 2.9-5.5 6.5-5.5s6.1 1.9 6.5 5.5', 'M16 5a3.3 3.3 0 0 1 0 6.2', 'M18 15c2 .7 3.2 2.3 3.5 5'],
  guest: ['M7 3.5v7', 'M4 3.5V8a3 3 0 0 0 6 0V3.5', 'M7 11v9.5', 'M17 20.5v-17c-2.5 1.2-3.5 4-3.5 7.5 0 1.7 1.2 2.5 3.5 2.5'],
  menu: ['M5 3.5h14v17H5z', 'M8.5 8h7', 'M8.5 12h7', 'M8.5 16h4'],
  log: ['M8 6h12.5', 'M8 12h12.5', 'M8 18h12.5', 'M3.8 6h.4', 'M3.8 12h.4', 'M3.8 18h.4'],
  print: ['M7 8V3.5h10V8', 'M7 17H3.5V8h17v9H17', 'M7 14h10v6.5H7z'],
  download: ['M12 4v11', 'm7 11 5 5 5-5', 'M4.5 20h15'],
  upload: ['M12 16V5', 'm7 9 5-5 5 5', 'M4.5 20h15'],
  label: ['M3.5 5.5h11l6 6.5-6 6.5h-11z', 'M7 10h5', 'M7 14h5'],
  edit: ['m4 20 1-4.5L16 4.5l3.5 3.5L8.5 19 4 20Z'],
  book: ['M5 4h14v16H5z', 'M9 4v16'],
};

export function icon(name, className = '') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of PATHS[name] || []) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function time(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function day(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export function names(list) {
  if (list.length < 2) return list[0] || '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

export function byName(a, b) {
  return a.name.localeCompare(b.name);
}

/** A labelled control. The control must carry the id passed in. */
export function field(id, label, control, hint) {
  if (hint) control.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    control,
    hint && h('p', { class: 'hint', id: `${id}-hint` }, hint));
}

export function select(id, options, value, onchange, props = {}) {
  const node = h('select', { id, onchange: (e) => onchange(e.target.value), ...props },
    options.map((o) => h('option', { value: o.value, disabled: o.disabled }, o.label)));
  node.value = value ?? '';
  return node;
}

export function button(label, props = {}, iconName) {
  return h('button', { type: 'button', ...props, class: `btn ${props.class || ''}`.trim() }, iconName && icon(iconName), h('span', null, label));
}

export function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
