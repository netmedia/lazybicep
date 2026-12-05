// The look every LazyBicep page shares (the setup view, the project page, the catalog, the runs, the plan): LazySpec's,
// on VS Code's own theme tokens. Buttons and bars take the theme's colours (light, dark and high contrast work), the
// states Netmedia's green, amber and grey (the contributed lazybicep.* colours), Netmedia's red only in the banner.
// No vscode import: the pages are unit-tested as HTML.

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Line icons drawn like codicons: 16 px, currentColor.
const PATHS: Record<string, string> = {
  edit: '<path d="M11.2 2.3l2.5 2.5-7.9 7.9-3.3.8.8-3.3z"/><path d="M9.8 3.7l2.5 2.5"/>',
  check: '<path d="M3 8.5l3 3 7-7"/>',
  trash: '<path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4.2 4.5l.7 9h6.2l.7-9"/>',
  code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.6-3.7"/><path d="M13 2.5v3h-3"/>',
  warning: '<path d="M8 2.2l6.3 11H1.7z"/><path d="M8 6.5v3.2M8 11.3v.2"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
  file: '<path d="M3.5 1.5h5.5l3.5 3.5v9.5h-9z"/><path d="M9 1.5V5h3.5"/>',
  layers: '<path d="M8 2l6 3-6 3-6-3z"/><path d="M2 8l6 3 6-3M2 11l6 3 6-3"/>',
  pass: '<circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-3.7"/>',
  circle: '<circle cx="8" cy="8" r="5.5"/>',
  arrow: '<path d="M3 8h10M9 4l4 4-4 4"/>',
  server: '<path d="M2.5 2.5h11v4h-11zM2.5 9.5h11v4h-11z"/><path d="M5 4.5h.1M5 11.5h.1"/>',
  database: '<ellipse cx="8" cy="3.8" rx="5" ry="1.8"/><path d="M3 3.8v8.4c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V3.8M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8"/>',
  key: '<circle cx="5" cy="10.5" r="2.8"/><path d="M7 8.5l6-6M11 4.5l1.5 1.5M9.5 6l1.2 1.2"/>',
  globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 2 1.8 10 0 12M8 2c-1.8 2-1.8 10 0 12"/>',
  rocket: '<path d="M9.5 2.5c2.5 0 4 1.5 4 4L8 12 4 8z"/><path d="M5.5 9.5L3 13l3.5-2.5M10.5 5.5h.1"/>',
  repo: '<path d="M4 2.5h8.5v9H4.5a1.5 1.5 0 0 0 0 3h8"/><path d="M4 2.5v10"/>',
  package: '<path d="M8 1.8l5.5 3v6.4L8 14.2 2.5 11.2V4.8z"/><path d="M2.5 4.8L8 7.8l5.5-3M8 7.8v6.4"/>',
  shield: '<path d="M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4C5.2 13 3 10.8 3 7.8v-4z"/>',
  play: '<path d="M5 3l8 5-8 5z"/>',
  eye: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  queue: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>',
  chart: '<path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5"/>',
  folder: '<path d="M1.8 3.5h4.5l1.5 1.5h6.4v8H1.8z"/>',
  cloud: '<path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-1A3.3 3.3 0 0 1 11.5 12.5z"/>',
  plug: '<path d="M6 2v3M10 2v3M4.5 5h7v3a3.5 3.5 0 0 1-7 0zM8 11.5V14"/>',
  add: '<path d="M8 3v10M3 8h10"/>',
  search: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
  bug: '<path d="M5 6h6v4a3 3 0 0 1-6 0zM8 6v7M3 8h2M11 8h2M3.5 12l1.8-1M12.5 12l-1.8-1M6 6a2 2 0 0 1 4 0"/>',
  lb: '<path d="M2.5 2.5h4.5v4.5H2.5zM9 9h4.5v4.5H9zM7 4.8h4.2V9M4.8 7v4.2H9"/>',
  stop: '<path d="M4 4h8v8H4z"/>',
  swap: '<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/>',
  coin: '<circle cx="8" cy="8" r="6"/><path d="M10 5.8c-.4-.6-1.1-.9-2-.9-1.2 0-2 .6-2 1.5 0 2 4 1 4 3.1 0 .9-.8 1.6-2 1.6-.9 0-1.7-.4-2.1-1M8 3.8v1.1M8 11.1v1.1"/>',
  link: '<path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1"/>',
  back: '<path d="M13 8H3M7 4L3 8l4 4"/>',
};

/** A line icon, sized like a codicon. */
export function icon(name: string, cls = ''): string {
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 16 16" aria-hidden="true">${PATHS[name] ?? ''}</svg>`;
}

/** The styles every page starts with. */
export const BASE_CSS = `
* { box-sizing: border-box; }
/* Netmedia's colours, as LazySpec has them (netmedia.io): its red, green and amber, in the shade for a light or a
   dark theme; buttons and links red, bars green. High contrast keeps the theme's own. */
body { --nm-accent: #db363f; --nm-accent-text: #c92030; --nm-soft: rgba(219, 54, 63, .07); --nm-green: #3e9c6a; --nm-amber: #c98a1c; --nm-ink: #6b6b6b;
  --nm-btn: #db363f; --nm-btn-hover: #c92030; --nm-btn-fg: #fff; }
body.vscode-dark { --nm-accent: #ff747c; --nm-accent-text: #ff8a91; --nm-soft: rgba(255, 116, 124, .09); --nm-green: #5cbf8a; --nm-amber: #e0a63e; --nm-ink: #a9adb4;
  --nm-btn: #db363f; --nm-btn-hover: #e73942; }
body.vscode-high-contrast, body.vscode-high-contrast-light { --nm-accent: var(--vscode-textLink-foreground); --nm-accent-text: var(--vscode-textLink-foreground); --nm-soft: transparent;
  --nm-green: var(--vscode-testing-iconPassed); --nm-amber: var(--vscode-editorWarning-foreground); --nm-ink: var(--vscode-foreground);
  --nm-btn: var(--vscode-button-background); --nm-btn-hover: var(--vscode-button-hoverBackground); --nm-btn-fg: var(--vscode-button-foreground); }
body { margin: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
.ico { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; vertical-align: -3px; }
a { color: var(--nm-accent-text); text-decoration: none; cursor: pointer; }
a:hover { color: var(--nm-accent-text); text-decoration: underline; }
.muted { color: var(--vscode-descriptionForeground); }
.mono { font-family: var(--vscode-editor-font-family); font-size: .95em; }
.grow { flex: 1; min-width: 0; }
.nowrap { white-space: nowrap; }

/* Buttons: Netmedia red (secondary: VS Code's). */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 26px; padding: 2px 12px; border: 1px solid var(--vscode-button-border, transparent); border-radius: 2px;
  font: inherit; line-height: 18px; cursor: pointer; background: var(--nm-btn); color: var(--nm-btn-fg); white-space: nowrap; }
.btn:hover { background: var(--nm-btn-hover); }
.btn.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
.btn.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
.btn.danger { background: var(--vscode-inputValidation-errorBorder, #be1100); color: #fff; }
.btn.small { min-height: 22px; padding: 1px 9px; }
.btn[disabled] { opacity: .5; cursor: default; }
.btn.busy { opacity: .85; }
.btn.busy::before { content: ''; width: 11px; height: 11px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: nm-spin .7s linear infinite; flex: none; }
.btn.busy .ico { display: none; }
@keyframes nm-spin { to { transform: rotate(360deg); } }

/* Action-bar buttons: an icon (and a word), the toolbar's hover. */
.act { display: inline-flex; align-items: center; gap: 4px; height: 22px; min-width: 22px; padding: 0 3px; border: none; border-radius: 5px; background: none;
  color: var(--vscode-icon-foreground, var(--vscode-foreground)); font: inherit; cursor: pointer; white-space: nowrap; }
.act.label { padding: 0 6px 0 4px; }
.act:hover:not([disabled]) { background: var(--vscode-toolbar-hoverBackground); }
.act[disabled] { opacity: .4; cursor: default; }
.btn:focus-visible, .act:focus-visible, .row:focus-visible, .tab:focus-visible, .chip:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.icons { display: inline-flex; gap: 1px; align-items: center; }

/* Hues: a section, a count or an icon takes one with h-<hue>; tint colours an icon or text in it. */
.h-accent { --hue: var(--nm-accent); } .h-green { --hue: var(--nm-green); } .h-amber { --hue: var(--nm-amber); } .h-ink { --hue: var(--nm-ink); }
.tint { color: var(--hue); }
.ok { color: var(--nm-green); } .warn { color: var(--nm-amber); } .off { color: var(--vscode-disabledForeground); } .err { color: var(--vscode-errorForeground); }
.blue { color: var(--nm-accent-text); }

/* Section headers and list rows: the side bar's. */
.section { margin-top: 14px; }
.section-title { display: flex; align-items: baseline; gap: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .02em;
  color: var(--vscode-sideBarSectionHeader-foreground, var(--vscode-foreground)); margin: 0 0 4px; }
.section-title::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--hue, var(--nm-accent)); flex: none; align-self: center; }
.section-title .count { font-weight: 400; color: var(--vscode-descriptionForeground); text-transform: none; letter-spacing: 0; }
.row { display: flex; align-items: center; gap: 8px; min-height: 24px; padding: 1px 6px; margin: 0 -6px; border-radius: 2px; color: inherit; cursor: pointer; }
.row:hover { background: var(--vscode-list-hoverBackground); text-decoration: none; color: inherit; }
.row.sel { background: var(--nm-soft); box-shadow: inset 2px 0 0 var(--nm-accent); }
.row .grow { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row .n { color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; white-space: nowrap; font-size: .92em; }
.row .d { color: var(--vscode-descriptionForeground); font-size: .92em; }
.row b { font-weight: 600; }
.row.static { cursor: default; } .row.static:hover { background: none; }
.row .icons { visibility: hidden; } .row:hover .icons, .row.sel .icons, .row:focus-within .icons { visibility: visible; }

/* Progress: Netmedia green, thin. */
.meter { height: 4px; border-radius: 2px; background: var(--vscode-scrollbarSlider-background); overflow: hidden; }
.meter > i { display: block; height: 100%; background: var(--nm-green); border-radius: 2px; }
.meter.amber > i { background: var(--nm-amber); }
.bar { display: flex; justify-content: space-between; gap: 8px; font-size: .92em; color: var(--vscode-descriptionForeground); margin-bottom: 3px; }

/* Counts. */
.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.stat { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-left: 3px solid var(--hue, var(--nm-accent)); border-radius: 4px; padding: 5px 6px 5px 8px; min-width: 0; background: var(--vscode-editor-background); }
.stat b { display: block; font-size: 1.3em; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.3; }
.stat span { display: block; color: var(--vscode-descriptionForeground); font-size: .9em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* A notice: the editor's inline warning. */
.callout { border-left: 3px solid var(--vscode-editorWarning-foreground); background: var(--vscode-inputValidation-warningBackground, var(--vscode-textBlockQuote-background));
  padding: 8px 12px; border-radius: 0 3px 3px 0; margin-top: 8px; }
.callout .head { display: flex; align-items: center; gap: 6px; font-weight: 600; margin-bottom: 4px; }
.callout .head .ico { color: var(--vscode-editorWarning-foreground); }
.callout .actions { margin-top: 8px; }

/* States: a dot and a word, or a chip. */
.dots { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: .92em; color: var(--vscode-descriptionForeground); }
.pill { display: inline-flex; align-items: center; gap: 5px; font-size: .92em; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.pill::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: currentColor; flex: none; }
.pill.done::before { background: var(--nm-green); } .pill.open::before { background: var(--nm-amber); } .pill.blue::before { background: var(--nm-accent); }
.pill.none::before { background: transparent; border: 1px solid var(--vscode-descriptionForeground); }
.chip { display: inline-block; font-size: 11px; font-weight: 600; padding: 0 7px; border-radius: 2px; line-height: 18px; white-space: nowrap; letter-spacing: .02em; }
.chip.ok { background: color-mix(in srgb, var(--nm-green) 18%, transparent); color: var(--nm-green); }
.chip.warn { background: color-mix(in srgb, var(--nm-amber) 20%, transparent); color: var(--nm-amber); }
.chip.off { background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); opacity: .75; }
.chip.run { background: color-mix(in srgb, var(--nm-accent) 14%, transparent); color: var(--nm-accent-text); }
.chip.bad { background: color-mix(in srgb, var(--vscode-errorForeground) 18%, transparent); color: var(--vscode-errorForeground); }
.count-badge { font-size: 11px; padding: 0 6px; border-radius: 9px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); white-space: nowrap; }
.spin { width: 10px; height: 10px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; display: inline-block; animation: nm-spin .8s linear infinite; vertical-align: -1px; }

/* Cards and label/value lines. */
.card { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 3px; background: var(--vscode-editor-background); margin: 8px 0; }
.card > .top { display: flex; align-items: center; gap: 10px; padding: 7px 12px; min-height: 36px; }
.card > .top .k { font-weight: 600; } .card > .top .t { color: var(--vscode-descriptionForeground); }
.card.sel { border-left: 3px solid var(--nm-accent); }
.card.sel > .top { background: var(--nm-soft); }
.card > .body { padding: 8px 14px 12px 38px; display: flex; gap: 30px; flex-wrap: wrap; }
.card > .body > .col { flex: 1; min-width: 240px; }
.card a.top { color: inherit; } .card a.top:hover { text-decoration: none; background: var(--vscode-list-hoverBackground); }
.kv { display: flex; gap: 10px; line-height: 22px; } .kv .l { width: 84px; flex: none; color: var(--vscode-descriptionForeground); }

/* The Netmedia banner at the foot of a view. */
.brand { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 7px 10px; line-height: 1.6; background: var(--vscode-editor-background); }
.brand .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--nm-accent); margin-right: 6px; }
.brand .name { font-weight: 700; } .brand .nm { font-weight: 700; color: var(--nm-accent); }
.brand a { color: var(--nm-accent); } .brand .keys { color: inherit; } .brand .keys b { color: var(--nm-amber); font-weight: 700; margin-right: 3px; }
`;

/** A meter, its share done. */
export function meter(done: number, total: number, cls = ''): string {
  const pct = total ? Math.round((100 * done) / total) : 0;
  return `<div class="meter${cls ? ' ' + cls : ''}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>`;
}

/** A stat card. */
export function stat(value: string | number, label: string): string {
  return `<div class="stat"><b>${esc(String(value))}</b><span>${esc(label)}</span></div>`;
}

/** A section title with its count. */
export function title(text: string, count?: string | number): string {
  return `<div class="section-title">${esc(text)}${count !== undefined && count !== '' ? ` <span class="count">${esc(String(count))}</span>` : ''}</div>`;
}

/** What a click sends to the extension: a command with its arguments (data-run), or a page's own message (data-msg). */
export function run(command: string, args: unknown[] = []): string {
  return `data-run="${esc(command)}" data-args="${esc(JSON.stringify(args))}"`;
}
export function msg(m: Record<string, unknown>): string {
  return `data-msg="${esc(JSON.stringify(m))}"`;
}

/** An icon button of an action bar. */
export function act(name: string, label: string, attrs: string, word = false): string {
  return `<button class="act${word ? ' label' : ''}" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}>${icon(name)}${word ? esc(label) : ''}</button>`;
}

/** The Netmedia banner. */
export function brand(version: string): string {
  return `<div class="brand"><div><span class="dot"></span><span class="name">LazyBicep</span> <span class="muted">${esc(version)} by</span> <span class="nm">Netmedia</span></div>
<div class="muted"><a href="#" data-web="https://netmedia.agency" title="https://netmedia.agency">netmedia.agency</a> · <a href="#" class="keys" ${run('lazybicep.help')}><b>?</b>help and keys</a></div></div>`;
}

// The clicks of every page: a command (data-run), the page's own message (data-msg), a web link (data-web). A clicked
// button turns into a spinner until the page is drawn again (8 s at most).
const SCRIPT = `
const vscode = acquireVsCodeApi();
function busy(b) {
  if (!b.matches('.btn')) return;
  b.disabled = true; b.classList.add('busy');
  setTimeout(() => { b.disabled = false; b.classList.remove('busy'); }, 8000);
}
// The innermost element that does something wins (a button in a row, Source in a card's head).
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-web],[data-msg],[data-run]');
  if (!el) return;
  e.preventDefault();
  if (el.dataset.web) { vscode.postMessage({ web: el.dataset.web }); return; }
  if (el.dataset.msg) { if (!el.dataset.nobusy) busy(el); vscode.postMessage({ msg: JSON.parse(el.dataset.msg) }); return; }
  busy(el);
  vscode.postMessage({ run: el.dataset.run, args: JSON.parse(el.dataset.args || '[]') });
});
// Enter or Space on a focused row: its click.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.row[tabindex]')) { e.preventDefault(); e.target.click(); }
});
`;

/** A whole page: the base look, the page's CSS, its body, the shared clicks and the page's own script (nonce). */
export function page(o: { title: string; css?: string; body: string; nonce: string; cspSource: string; script?: string; bodyClass?: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${o.cspSource} data:; style-src ${o.cspSource} 'unsafe-inline'; script-src 'nonce-${o.nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
<style>${BASE_CSS}${o.css ?? ''}</style>
</head>
<body${o.bodyClass ? ` class="${o.bodyClass}"` : ''}>
${o.body}
<script nonce="${o.nonce}">${SCRIPT}${o.script ?? ''}</script>
</body>
</html>`;
}
