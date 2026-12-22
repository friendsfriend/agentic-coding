/** Shared self-contained shell for read-only environment MCP App views.
 * Every generated document remains standalone HTML with no external assets,
 * origins, storage or network access beyond the MCP host postMessage bridge. */
export type AppViewOptions = {
	title: string;
	eyebrow: string;
	heading: string;
	tool: string;
	filterPlaceholder?: string;
	filterLabel?: string;
	extraCss?: string;
	script: string;
};

function escapeHtml(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

const baseCss = `
:root {
	--ct-base: #eff1f5;
	--ct-mantle: #e6e9ef;
	--ct-crust: #dce0e8;
	--ct-surface0: #ccd0da;
	--ct-surface1: #bcc0cc;
	--ct-surface2: #acb0be;
	--ct-text: #4c4f69;
	--ct-text-strong: #3e4159;
	--ct-subtext1: #50536b;
	--ct-subtext0: #595c74;
	--ct-overlay1: #5c5f77;
	--ct-overlay0: #6c6f85;
	--ct-lavender: #3545a8;
	--ct-green: #0f6210;
	--ct-yellow: #7f4c00;
	--ct-red: #a80c2e;
	--ct-mauve: #6a2fae;
	--ct-teal: #0e5f68;
	--ct-radius: 10px;
	color-scheme: light;
	font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
	font-size: 13px;
	line-height: 1.45;
}
@media (prefers-color-scheme: dark) {
	:root:not([data-theme]) {
		--ct-base: #1e1e2e;
		--ct-mantle: #181825;
		--ct-crust: #11111b;
		--ct-surface0: #313244;
		--ct-surface1: #45475a;
		--ct-surface2: #585b70;
		--ct-text: #cdd6f4;
		--ct-text-strong: #cdd6f4;
		--ct-subtext1: #bac2de;
		--ct-subtext0: #a6adc8;
		--ct-overlay1: #7f849c;
		--ct-overlay0: #6c7086;
		--ct-lavender: #b4befe;
		--ct-green: #a6e3a1;
		--ct-yellow: #f9e2af;
		--ct-red: #f38ba8;
		--ct-mauve: #cba6f7;
		--ct-teal: #94e2d5;
		color-scheme: dark;
	}
}
:root[data-theme="dark"] {
	--ct-base: #1e1e2e;
	--ct-mantle: #181825;
	--ct-crust: #11111b;
	--ct-surface0: #313244;
	--ct-surface1: #45475a;
	--ct-surface2: #585b70;
	--ct-text: #cdd6f4;
	--ct-text-strong: #cdd6f4;
	--ct-subtext1: #bac2de;
	--ct-subtext0: #a6adc8;
	--ct-overlay1: #7f849c;
	--ct-overlay0: #6c7086;
	--ct-lavender: #b4befe;
	--ct-green: #a6e3a1;
	--ct-yellow: #f9e2af;
	--ct-red: #f38ba8;
	--ct-mauve: #cba6f7;
	--ct-teal: #94e2d5;
	color-scheme: dark;
}
*,
*::before,
*::after {
	box-sizing: border-box;
}
[hidden] {
	display: none !important;
}
html,
body {
	margin: 0;
	padding: 0;
	overflow: hidden;
	background: var(--ct-base);
}
body {
	color: var(--ct-text);
	-webkit-font-smoothing: antialiased;
	text-rendering: optimizeLegibility;
}
.mono {
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
}
button {
	height: 26px;
	padding: 0 9px;
	border: 1px solid var(--ct-surface1);
	border-radius: 6px;
	background: var(--ct-surface0);
	color: var(--ct-subtext1);
	font: inherit;
	cursor: pointer;
}
button:hover:not(:disabled) {
	background: var(--ct-surface1);
	color: var(--ct-text-strong);
}
button:disabled {
	opacity: 0.45;
	cursor: default;
}
button:focus-visible {
	outline: 2px solid var(--ct-lavender);
	outline-offset: 1px;
}
#view {
	padding: 8px;
	background: var(--ct-base);
}
.panel {
	display: flex;
	flex-direction: column;
	min-height: 0;
	background: var(--ct-mantle);
	border: 1px solid var(--ct-surface0);
	border-radius: var(--ct-radius);
	overflow: hidden;
}
.panel-header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 10px;
	flex-shrink: 0;
	padding: 10px 12px;
	background: var(--ct-crust);
	border-bottom: 1px solid var(--ct-surface0);
	cursor: pointer;
}
.panel.is-collapsed > :not(.panel-header) {
	display: none !important;
}
.panel.is-collapsed > .panel-header {
	border-bottom-color: transparent;
}
.collapse-toggle {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 20px;
	height: 24px;
	padding: 0;
	flex-shrink: 0;
	border: 1px solid transparent;
	border-radius: 6px;
	background: transparent;
	color: var(--ct-subtext0);
	cursor: pointer;
}
.collapse-toggle:hover:not(:disabled) {
	background: var(--ct-surface0);
	color: var(--ct-lavender);
}
.collapse-toggle:focus-visible {
	outline: 2px solid var(--ct-lavender);
	outline-offset: 1px;
}
.collapse-toggle svg {
	transform-origin: center;
	transition: transform 120ms ease;
}
.collapse-toggle[aria-expanded="true"] svg {
	transform: rotate(90deg);
}
.header-main {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
	flex: 1;
}
.title-line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 7px;
	min-width: 0;
}
.eyebrow {
	color: var(--ct-subtext0);
	font-size: 10px;
	font-weight: 600;
	letter-spacing: 0.04em;
	line-height: 16px;
	text-transform: uppercase;
}
h1 {
	margin: 0;
	color: var(--ct-text);
	font-size: 14px;
	font-weight: 600;
	line-height: 19px;
	overflow-wrap: anywhere;
}
.state-chip {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 7px;
	border: 1px solid var(--ct-surface1);
	border-radius: 999px;
	background: var(--ct-surface0);
	color: var(--ct-subtext1);
	font-size: 11px;
	line-height: 18px;
	white-space: nowrap;
}
.state-chip[data-tone="success"] {
	color: var(--ct-green);
}
.state-chip[data-tone="warning"] {
	color: var(--ct-yellow);
}
.state-chip[data-tone="error"] {
	color: var(--ct-red);
}
.context-line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.context-chip {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-width: 0;
	padding: 2px 7px;
	border: 1px solid var(--ct-surface1);
	border-radius: 7px;
	background: var(--ct-surface0);
	color: var(--ct-text);
	line-height: 16px;
}
.context-key {
	color: var(--ct-subtext1);
	font-size: 9px;
	font-weight: 700;
	letter-spacing: 0.05em;
	line-height: 14px;
	text-transform: uppercase;
}
.context-value {
	color: var(--ct-text);
	font-size: 12px;
	font-weight: 600;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.context-primary .context-value {
	color: var(--ct-lavender);
}
.header-actions {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 6px;
	flex: 0 1 auto;
	min-width: 0;
}
.filter-bar {
	display: flex;
	align-items: center;
	flex-shrink: 0;
	padding: 8px 12px;
	background: var(--ct-mantle);
	border-bottom: 1px solid var(--ct-surface0);
}
.search {
	flex: 1;
	width: 100%;
	min-width: 0;
	height: 28px;
	padding: 0 9px;
	border: 1px solid var(--ct-surface1);
	border-radius: 7px;
	background: var(--ct-mantle);
	color: var(--ct-text);
	font: inherit;
	font-size: 12px;
	line-height: 16px;
	-webkit-appearance: none;
	appearance: none;
}
.search::placeholder {
	color: var(--ct-subtext0);
}
.search:focus {
	outline: 2px solid var(--ct-lavender);
	outline-offset: 1px;
	border-color: var(--ct-lavender);
}
.search::-webkit-search-cancel-button {
	cursor: pointer;
}
.icon-button {
	width: 28px;
	height: 28px;
	padding: 0;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	border: 1px solid transparent;
	border-radius: 7px;
	background: transparent;
	color: var(--ct-subtext0);
}
.icon-button:hover:not(:disabled) {
	background: var(--ct-surface0);
	color: var(--ct-lavender);
}
.error,
.notice {
	margin: 8px 12px 0;
	padding: 7px 9px;
	border: 1px solid var(--ct-red);
	border-radius: 7px;
	background: var(--ct-crust);
	color: var(--ct-red);
	font-size: 12px;
	line-height: 17px;
	overflow-wrap: anywhere;
	flex-shrink: 0;
}
.notice {
	margin: 0;
	border-color: var(--ct-yellow);
	color: var(--ct-yellow);
	font-size: 11px;
	line-height: 16px;
}
.panel-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	min-height: 0;
	flex: 1 1 auto;
	padding: 10px 12px 12px;
	overflow-y: auto;
	scrollbar-width: thin;
	scrollbar-color: var(--ct-surface1) transparent;
}
.panel-body::-webkit-scrollbar {
	width: 8px;
}
.panel-body::-webkit-scrollbar-thumb {
	background: var(--ct-surface1);
	border-radius: 999px;
}
.panel-body::-webkit-scrollbar-track {
	background: transparent;
}
.metrics {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.metric {
	--tone: var(--ct-subtext0);
	display: flex;
	flex-direction: column;
	min-width: 88px;
	padding: 5px 9px 6px;
	border: 1px solid var(--tone);
	border-radius: 7px;
	background: var(--ct-crust);
}
.metric[data-tone="accent"] {
	--tone: var(--ct-lavender);
}
.metric[data-tone="success"] {
	--tone: var(--ct-green);
}
.metric[data-tone="warning"] {
	--tone: var(--ct-yellow);
}
.metric[data-tone="error"] {
	--tone: var(--ct-red);
}
.metric-value {
	color: var(--tone);
	font-size: 14px;
	font-weight: 700;
	line-height: 18px;
}
.metric-label {
	color: var(--ct-subtext1);
	font-size: 10px;
	line-height: 14px;
}
.section {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
}
.section-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 10px;
	min-width: 0;
}
.section-title {
	margin: 0;
	color: var(--ct-text);
	font-size: 12px;
	font-weight: 600;
	line-height: 17px;
}
.section-meta {
	color: var(--ct-subtext0);
	font-size: 11px;
	line-height: 16px;
	white-space: nowrap;
}
.items {
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.item {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
	padding: 8px 10px;
	border: 1px solid var(--ct-surface0);
	border-radius: 8px;
	background: var(--ct-base);
}
.item-main {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
	flex: 1;
}
.item-title {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.app-name {
	color: var(--ct-text);
	font-size: 13px;
	font-weight: 600;
	line-height: 18px;
	overflow-wrap: anywhere;
}
.kind-badge {
	display: inline-flex;
	align-items: center;
	padding: 0 6px;
	border: 1px solid var(--ct-surface1);
	border-radius: 999px;
	background: var(--ct-surface0);
	color: var(--ct-subtext1);
	font-size: 10px;
	line-height: 16px;
	white-space: nowrap;
}
.kind-badge[data-tone="accent"] {
	color: var(--ct-lavender);
	border-color: var(--ct-lavender);
}
.kind-badge[data-tone="success"] {
	color: var(--ct-green);
	border-color: var(--ct-green);
}
.kind-badge[data-tone="mauve"] {
	color: var(--ct-mauve);
	border-color: var(--ct-mauve);
}
.kind-badge[data-tone="warning"] {
	color: var(--ct-yellow);
	border-color: var(--ct-yellow);
}
.kind-badge[data-tone="error"] {
	color: var(--ct-red);
	border-color: var(--ct-red);
}
.item-sub {
	color: var(--ct-subtext0);
	font-size: 11px;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.field-label {
	color: var(--ct-subtext0);
	font-size: 10px;
	font-weight: 600;
	letter-spacing: 0.04em;
	line-height: 16px;
	text-transform: uppercase;
}
.muted-text {
	color: var(--ct-overlay1);
}
.id-chips {
	display: inline-flex;
	flex-wrap: wrap;
	gap: 4px;
	vertical-align: middle;
}
.id-chip,
.lease-tag {
	display: inline-flex;
	align-items: center;
	min-width: 0;
	max-width: 100%;
	padding: 0 6px;
	border: 1px solid var(--ct-surface1);
	border-radius: 6px;
	background: var(--ct-crust);
	color: var(--ct-subtext1);
	font-size: 10px;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.leases {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin-top: 2px;
}
.lease-heading {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 6px;
}
.lease-list {
	display: flex;
	flex-direction: column;
	gap: 4px;
}
.lease {
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: 5px 7px;
	border: 1px solid var(--ct-surface0);
	border-radius: 6px;
	background: var(--ct-mantle);
}
.lease-main {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 5px;
	min-width: 0;
}
.lease-target {
	color: var(--ct-text);
	font-size: 11px;
	font-weight: 600;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.lease-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 10px;
	color: var(--ct-subtext0);
	font-size: 10px;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.lease-meta-item {
	min-width: 0;
}
.footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-shrink: 0;
	padding: 6px 12px;
	background: var(--ct-crust);
	border-top: 1px solid var(--ct-surface0);
}
.footer-status {
	min-width: 0;
	color: var(--ct-subtext0);
	font-size: 12px;
	line-height: 16px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.footer-status:empty {
	display: none;
}
.footer-meta {
	flex-shrink: 0;
	color: var(--ct-overlay1);
	font-size: 11px;
	line-height: 16px;
	white-space: nowrap;
}
.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 3px;
	margin: auto 0;
	padding: 24px 12px;
	text-align: center;
}
.empty strong {
	color: var(--ct-text);
	font-size: 13px;
	font-weight: 600;
}
.empty-detail {
	max-width: 440px;
	color: var(--ct-subtext0);
	font-size: 12px;
	line-height: 17px;
}
@media (max-width: 700px) {
	.panel-header {
		padding: 8px 10px;
	}
	.filter-bar {
		padding: 8px 10px;
	}
	.error {
		margin: 8px 10px 0;
	}
	.panel-body {
		padding: 8px 10px 10px;
	}
	.footer {
		padding: 6px 10px;
	}
	.item {
		padding: 7px 8px;
	}
}
@media (prefers-reduced-motion: reduce) {
	* {
		transition: none !important;
	}
}
`;

const extraCss = `
.content {
	display: flex;
	flex-direction: column;
	gap: 10px;
	min-width: 0;
}
.table-wrap {
	overflow-x: auto;
	border: 1px solid var(--ct-surface0);
	border-radius: 8px;
	background: var(--ct-base);
}
table.data {
	width: 100%;
	border-collapse: collapse;
	font-size: 11px;
	line-height: 16px;
}
.data th {
	position: sticky;
	top: 0;
	padding: 6px 8px;
	background: var(--ct-crust);
	border-bottom: 1px solid var(--ct-surface0);
	color: var(--ct-subtext0);
	font-size: 10px;
	font-weight: 700;
	letter-spacing: 0.04em;
	text-align: left;
	text-transform: uppercase;
	white-space: nowrap;
}
.data td {
	padding: 6px 8px;
	border-bottom: 1px solid var(--ct-surface0);
	color: var(--ct-text);
	vertical-align: top;
	overflow-wrap: anywhere;
}
.data tr:last-child td {
	border-bottom: 0;
}
.code-block {
	margin: 0;
	padding: 8px 10px;
	border: 1px solid var(--ct-surface0);
	border-radius: 8px;
	background: var(--ct-crust);
	color: var(--ct-text);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	line-height: 1.55;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}
.code-block.diff {
	padding: 0;
	white-space: pre;
	overflow-x: auto;
	font-size: 10.5px;
}
.diff-line {
	display: block;
	min-width: max-content;
	padding: 0 8px;
}
.diff-line:first-child {
	padding-top: 4px;
}
.diff-line:last-child {
	padding-bottom: 4px;
}
.diff-add {
	color: var(--ct-green);
}
.diff-del {
	color: var(--ct-red);
}
.diff-hunk {
	color: var(--ct-lavender);
}
.diff-meta {
	color: var(--ct-subtext0);
}
.body-text {
	margin: 0;
	color: var(--ct-text);
	font-size: 12px;
	line-height: 1.55;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}
.kv {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: 4px 10px;
	margin: 0;
	font-size: 11px;
	line-height: 16px;
}
.kv dt {
	color: var(--ct-subtext0);
	font-size: 10px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
}
.kv dd {
	margin: 0;
	color: var(--ct-text);
	overflow-wrap: anywhere;
}
.chip-row {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	min-width: 0;
}
.stack {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
}
.row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-width: 0;
}
.mono-wrap {
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	overflow-wrap: anywhere;
}
.nested {
	padding: 6px 8px;
	border: 1px solid var(--ct-surface0);
	border-radius: 6px;
	background: var(--ct-mantle);
}
.nested .nested {
	background: var(--ct-crust);
}
.divider {
	height: 1px;
	background: var(--ct-surface0);
	margin: 2px 0;
}
.log-pane {
	max-height: none;
	overflow: visible;
}
`;

const runtimeScript = String.raw`
	var parentWindow = window.parent;
	var nextId = 1;
	var pending = new Map();
	var lastHeight = -1;
	var state = {
		result: null,
		loading: false,
		requestSeq: 0,
		filter: "",
		collapsed: true,
		containerHeight: 0,
		containerMaxHeight: 0,
		input: null
	};
	var els = {
		view: document.getElementById("view"),
		panel: document.getElementById("panel"),
		panelHeader: document.querySelector("#panel .panel-header"),
		collapseToggle: document.querySelector("#panel .collapse-toggle"),
		stateChip: document.getElementById("state-chip"),
		contextLine: document.getElementById("context-line"),
		filter: document.getElementById("filter"),
		refresh: document.getElementById("refresh"),
		error: document.getElementById("error"),
		metrics: document.getElementById("metrics"),
		notice: document.getElementById("notice"),
		content: document.getElementById("content"),
		empty: document.getElementById("empty"),
		emptyTitle: document.getElementById("empty-title"),
		emptyDetail: document.getElementById("empty-detail"),
		footerStatus: document.getElementById("footer-status"),
		footerMeta: document.getElementById("footer-meta")
	};

	function send(message) {
		parentWindow.postMessage(message, "*");
	}

	function request(method, params) {
		return new Promise(function (resolve, reject) {
			var id = nextId++;
			pending.set(id, { resolve: resolve, reject: reject });
			send({
				jsonrpc: "2.0",
				id: id,
				method: method,
				params: params || {}
			});
		});
	}

	function notify(method, params) {
		send({ jsonrpc: "2.0", method: method, params: params || {} });
	}

	function reportHeight() {
		var height = Math.ceil(els.view.getBoundingClientRect().height);
		if (height > 0 && height !== lastHeight) {
			lastHeight = height;
			notify("ui/notifications/size-changed", { height: height });
		}
	}

	function fitToContainer() {
		var limit =
			state.containerHeight > 0
				? state.containerHeight
				: state.containerMaxHeight;
		if (!(limit > 0)) {
			els.panel.style.maxHeight = "";
			return;
		}
		els.panel.style.maxHeight = Math.max(0, Math.floor(limit - 16)) + "px";
	}

	var heightFrame = 0;
	var scheduleHeight = function () {
		fitToContainer();
		reportHeight();
		if (heightFrame) cancelAnimationFrame(heightFrame);
		heightFrame = requestAnimationFrame(function () {
			heightFrame = 0;
			fitToContainer();
			reportHeight();
		});
	};

	if (typeof ResizeObserver === "function") {
		new ResizeObserver(scheduleHeight).observe(els.view);
	}
	window.addEventListener("resize", scheduleHeight);

	function applyHostContext(context) {
		if (!context || typeof context !== "object") return;
		if (context.theme === "dark" || context.theme === "light") {
			document.documentElement.setAttribute("data-theme", context.theme);
		}
		if ("containerDimensions" in context) {
			var dimensions =
				context.containerDimensions &&
				typeof context.containerDimensions === "object"
					? context.containerDimensions
					: {};
			state.containerHeight =
				typeof dimensions.height === "number" &&
				Number.isFinite(dimensions.height) &&
				dimensions.height > 0
					? dimensions.height
					: 0;
			state.containerMaxHeight =
				!state.containerHeight &&
				typeof dimensions.maxHeight === "number" &&
				Number.isFinite(dimensions.maxHeight) &&
				dimensions.maxHeight > 0
					? dimensions.maxHeight
					: 0;
		}
		var styles = context.styles;
		if (styles && typeof styles === "object") {
			if (styles.variables && typeof styles.variables === "object") {
				Object.keys(styles.variables).forEach(function (name) {
					if (name.slice(0, 2) !== "--") return;
					var value = styles.variables[name];
					if (typeof value === "string") {
						document.documentElement.style.setProperty(name, value);
					}
				});
			}
			if (
				styles.css &&
				typeof styles.css.fonts === "string" &&
				!document.getElementById("host-fonts")
			) {
				var fontStyle = document.createElement("style");
				fontStyle.id = "host-fonts";
				fontStyle.textContent = styles.css.fonts;
				document.head.appendChild(fontStyle);
			}
		}
		scheduleHeight();
	}

	function text(value) {
		return typeof value === "string" ? value : "";
	}

	function finite(value) {
		return typeof value === "number" && Number.isFinite(value);
	}

	function inputObject(params) {
		if (!params || typeof params !== "object") return null;
		return params.arguments && typeof params.arguments === "object"
			? params.arguments
			: params;
	}

	function resultText(result) {
		if (!result || !Array.isArray(result.content)) return "";
		return result.content
			.filter(function (part) {
				return part && part.type === "text" && typeof part.text === "string";
			})
			.map(function (part) {
				return part.text;
			})
			.join(" ");
	}

	function payloadFrom(result) {
		if (!result || typeof result !== "object") return null;
		if (result.isError === true) {
			throw new Error(
				resultText(result) || "The environment server refused the request."
			);
		}
		if (
			result.structuredContent &&
			typeof result.structuredContent === "object"
		) {
			return result.structuredContent;
		}
		var raw = resultText(result);
		if (!raw) return null;
		try {
			var parsed = JSON.parse(raw);
			return parsed && typeof parsed === "object" ? parsed : null;
		} catch (error) {
			return null;
		}
	}

	function element(tag, className, content) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (content !== undefined) node.textContent = content;
		return node;
	}

	function clear(node) {
		if (node) node.textContent = "";
	}

	function showError(message) {
		if (!message) {
			els.error.hidden = true;
			els.error.textContent = "";
			return;
		}
		els.error.hidden = false;
		els.error.textContent = message;
	}

	function showEmpty(title, detail) {
		els.empty.hidden = false;
		els.emptyTitle.textContent = title;
		els.emptyDetail.textContent = detail;
	}

	function setNotice(message) {
		if (!message) {
			els.notice.hidden = true;
			els.notice.textContent = "";
			return;
		}
		els.notice.hidden = false;
		els.notice.textContent = message;
	}

	function setHeaderChip(label, tone) {
		els.stateChip.removeAttribute("data-tone");
		if (!label) {
			els.stateChip.hidden = true;
			els.stateChip.textContent = "";
			return;
		}
		els.stateChip.hidden = false;
		els.stateChip.textContent = label;
		if (tone) els.stateChip.setAttribute("data-tone", tone);
	}

	function appendContext(key, value, full, primary) {
		if (!value) return;
		var chip = element(
			"span",
			"context-chip" + (primary ? " context-primary" : "")
		);
		chip.appendChild(element("span", "context-key", key));
		chip.appendChild(element("span", "context-value", value));
		if (full && full !== value) chip.title = full;
		els.contextLine.appendChild(chip);
		return chip;
	}

	function appendMetric(value, label, tone) {
		var box = element("div", "metric");
		if (tone) box.setAttribute("data-tone", tone);
		box.appendChild(element("span", "metric-value", String(value)));
		box.appendChild(element("span", "metric-label", label));
		els.metrics.appendChild(box);
		els.metrics.hidden = false;
		return box;
	}

	function appendBadge(parent, label, tone, title) {
		var badge = element("span", "kind-badge", label);
		if (tone) badge.setAttribute("data-tone", tone);
		if (title) badge.title = title;
		parent.appendChild(badge);
		return badge;
	}

	function appendMetaRow(parent, label, parts) {
		var row = element("div", "item-sub");
		row.appendChild(element("span", "field-label", label));
		var clean = (parts || []).filter(Boolean);
		if (!clean.length) {
			row.appendChild(document.createTextNode(" "));
			row.appendChild(element("span", "muted-text", "None recorded"));
			parent.appendChild(row);
			return row;
		}
		clean.forEach(function (part, index) {
			row.appendChild(
				document.createTextNode(index === 0 ? " " : " \u00b7 ")
			);
			if (typeof part === "string") {
				row.appendChild(document.createTextNode(part));
			} else {
				row.appendChild(part);
			}
		});
		parent.appendChild(row);
		return row;
	}

	function makeSection(title, meta) {
		var root = element("section", "section");
		var head = element("div", "section-head");
		head.appendChild(element("h2", "section-title", title));
		var metaNode = element("span", "section-meta", meta || "");
		head.appendChild(metaNode);
		root.appendChild(head);
		var items = element("div", "items");
		root.appendChild(items);
		return { root: root, items: items, meta: metaNode };
	}

	function makeCard(title, badges) {
		var item = element("article", "item");
		var main = element("div", "item-main");
		var titleLine = element("div", "item-title");
		if (title) {
			titleLine.appendChild(
				typeof title === "string"
					? element("span", "app-name", title)
					: title
			);
		}
		(badges || []).forEach(function (badge) {
			titleLine.appendChild(badge);
		});
		main.appendChild(titleLine);
		item.appendChild(main);
		return { item: item, main: main };
	}

	function makeKv(rows) {
		var list = element("dl", "kv");
		(rows || []).forEach(function (row) {
			if (!row) return;
			list.appendChild(element("dt", "", row[0]));
			var value = row[1];
			var dd = element("dd", "");
			if (typeof value === "string") dd.textContent = value;
			else if (value) dd.appendChild(value);
			list.appendChild(dd);
		});
		return list;
	}

	function shortId(value) {
		var id = text(value);
		if (!id) return "";
		return id.length > 12 ? id.slice(0, 8) : id;
	}

	function idSpan(value, prefix, monoClass) {
		var id = text(value);
		if (!id) return null;
		var node = element(
			"span",
			monoClass || "mono",
			(prefix ? prefix + " " : "") + shortId(id)
		);
		if (shortId(id) !== id) node.title = id;
		return node;
	}

	function formatWhen(value) {
		if (finite(value)) {
			try {
				return new Date(value).toLocaleString([], {
					month: "short",
					day: "numeric",
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit"
				});
			} catch (error) {
				return "";
			}
		}
		if (typeof value !== "string" || !value.trim()) return "";
		var parsed = Date.parse(value);
		if (!Number.isFinite(parsed)) return value;
		try {
			return new Date(parsed).toLocaleString([], {
				month: "short",
				day: "numeric",
				hour: "2-digit",
				minute: "2-digit",
				second: "2-digit"
			});
		} catch (error) {
			return value;
		}
	}

	function formatDate(value) {
		if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
			var parsed = Date.parse(value);
			if (Number.isFinite(parsed)) {
				try {
					return new Date(parsed).toISOString().slice(0, 10);
				} catch (error) {
					/* fall through */
				}
			}
		}
		return formatWhen(value);
	}

	function formatTimeZone(value) {
		var parsed =
			typeof value === "number" ? value : Date.parse(text(value));
		if (!Number.isFinite(parsed)) return "";
		try {
			return new Date(parsed).toLocaleString([], {
				month: "short",
				day: "numeric",
				hour: "2-digit",
				minute: "2-digit",
				second: "2-digit",
				timeZoneName: "short"
			});
		} catch (error) {
			return formatWhen(value);
		}
	}

	function formatDuration(ms) {
		if (!finite(ms)) return "";
		if (ms < 0) return "";
		if (ms < 1000) return Math.round(ms) + " ms";
		var sec = ms / 1000;
		if (sec < 60) {
			var digits = sec < 10 ? 1 : 0;
			return sec.toFixed(digits).replace(/\.0$/, "") + " s";
		}
		var mins = Math.floor(sec / 60);
		var rem = Math.round(sec % 60);
		if (mins < 60) return mins + "m " + rem + "s";
		var hours = Math.floor(mins / 60);
		return hours + "h " + (mins % 60) + "m";
	}

	function formatBytes(value) {
		if (!finite(value) || value < 0) return "";
		var units = ["B", "KB", "MB", "GB", "TB"];
		var amount = value;
		var index = 0;
		while (amount >= 1024 && index < units.length - 1) {
			amount /= 1024;
			index += 1;
		}
		return (
			(index === 0 ? String(Math.round(amount)) : amount.toFixed(amount < 10 ? 2 : 1)) +
			" " +
			units[index]
		);
	}

	function formatNumber(value, digits) {
		if (!finite(value)) return "";
		return value.toLocaleString([], {
			maximumFractionDigits: digits === undefined ? 2 : digits
		});
	}

	function formatPercent(value) {
		if (!finite(value)) return "";
		return formatNumber(value, 2) + "%";
	}

	function capitalize(value) {
		var raw = text(value);
		return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
	}

	function queryTokens(query) {
		return text(query)
			.trim()
			.toLowerCase()
			.split(/\s+/)
			.filter(Boolean);
	}

	function matchesValues(values, query) {
		var tokens = queryTokens(query);
		if (!tokens.length) return true;
		var haystack = (values || [])
			.filter(function (value) {
				return typeof value === "string" && value.length > 0;
			})
			.join(" ")
			.toLowerCase();
		return tokens.every(function (token) {
			return haystack.indexOf(token) !== -1;
		});
	}

	function diffElement(diff, query) {
		var pre = element("pre", "code-block diff");
		var raw = text(diff);
		var lines = raw ? raw.split("\n") : [];
		var tokens = queryTokens(query || "");
		if (tokens.length) {
			lines = lines.filter(function (line) {
				var lower = line.toLowerCase();
				return tokens.every(function (token) {
					return lower.indexOf(token) !== -1;
				});
			});
		}
		if (!lines.length) {
			pre.appendChild(
				element(
					"span",
					"diff-line diff-meta",
					raw && tokens.length ? "No diff lines match this filter." : "No diff recorded."
				)
			);
			return pre;
		}
		lines.forEach(function (line) {
			var span = element("span", "diff-line");
			if (line.startsWith("diff --git") || line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ "))
				span.className += " diff-meta";
			else if (line.startsWith("@@")) span.className += " diff-hunk";
			else if (line.startsWith("+")) span.className += " diff-add";
			else if (line.startsWith("-")) span.className += " diff-del";
			span.textContent = line || " ";
			pre.appendChild(span);
		});
		return pre;
	}

	function codeElement(value, query) {
		var raw = text(value);
		if (!raw.trim()) return element("pre", "code-block", "No output recorded.");
		var lines = raw.split("\n");
		var tokens = queryTokens(query || "");
		if (tokens.length) {
			lines = lines.filter(function (line) {
				var lower = line.toLowerCase();
				return tokens.every(function (token) {
					return lower.indexOf(token) !== -1;
				});
			});
			if (!lines.length)
				return element("pre", "code-block", "No output lines match this filter.");
		}
		return element("pre", "code-block", lines.join("\n"));
	}

	function setFooter(status, meta, title) {
		els.footerStatus.textContent = status || "";
		els.footerMeta.textContent = meta || "";
		if (title) els.footerStatus.title = title;
		else if (status) els.footerStatus.title = status;
		else els.footerStatus.removeAttribute("title");
		if (meta) els.footerMeta.title = meta;
		else els.footerMeta.removeAttribute("title");
	}

	var view = {
		render: null,
		header: null,
		footer: null,
		refreshArgs: null,
		emptyTitle: "Data unavailable",
		emptyDetail: "Open the tool call again to load this read-only view."
	};

	/*__VIEW_SCRIPT__*/

	function renderAll() {
		clear(els.contextLine);
		setHeaderChip("");
		clear(els.metrics);
		els.metrics.hidden = true;
		setNotice("");
		clear(els.content);
		els.empty.hidden = true;
		els.emptyTitle.textContent = "";
		els.emptyDetail.textContent = "";
		els.refresh.disabled = Boolean(state.loading);
		var payload =
			state.result && typeof state.result === "object" ? state.result : null;
		if (payload && typeof view.header === "function") {
			try {
				view.header(payload);
			} catch (error) {
				showError(error && error.message ? error.message : String(error));
			}
		}
		if (!payload) {
			showEmpty(
				state.loading ? "Loading…" : view.emptyTitle,
				state.loading
					? "Reading data from the environment server."
					: view.emptyDetail
			);
		} else if (typeof view.render === "function") {
			try {
				view.render(payload, state.filter || "");
			} catch (error) {
				showError(error && error.message ? error.message : String(error));
				showEmpty("View unavailable", "The result could not be rendered.");
			}
		}
		if (typeof view.footer === "function") {
			if (state.loading) {
				setFooter(payload ? "Refreshing…" : "Loading…", "");
			} else {
				view.footer(payload);
			}
		} else if (state.loading) {
			setFooter(payload ? "Refreshing…" : "Loading…", "");
		} else {
			setFooter("", "");
		}
		scheduleHeight();
	}

	function refresh() {
		if (state.loading) return;
		state.loading = true;
		showError("");
		renderAll();
		var seq = state.requestSeq + 1;
		state.requestSeq = seq;
		var input = inputObject(state.input) || {};
		var args =
			typeof view.refreshArgs === "function"
				? view.refreshArgs(input)
				: input;
		request("tools/call", {
			name: TOOL_NAME,
			arguments: args || {}
		})
			.then(function (result) {
				if (seq !== state.requestSeq) return;
				state.loading = false;
				try {
					var payload = payloadFrom(result);
					if (!payload || typeof payload !== "object")
						throw new Error(
							"The environment server returned unreadable view data."
						);
					state.result = payload;
					showError("");
					renderAll();
				} catch (error) {
					showError(
						error && error.message ? error.message : String(error)
					);
					renderAll();
				}
			})
			.catch(function (error) {
				if (seq !== state.requestSeq) return;
				state.loading = false;
				showError(
					"Could not refresh view: " +
						(error && error.message ? error.message : String(error))
				);
				renderAll();
			});
	}

	function applyToolInput(params) {
		var input = inputObject(params);
		if (!input) return;
		state.input = input;
		if (!state.result) state.loading = true;
		renderAll();
	}

	function adoptResult(result) {
		var payload = payloadFrom(result);
		if (!payload || typeof payload !== "object") {
			throw new Error(
				"The environment server returned unreadable view data."
			);
		}
		state.result = payload;
		state.loading = false;
		showError("");
		renderAll();
	}

	function setCollapsed(collapsed) {
		state.collapsed = collapsed;
		els.panel.classList.toggle("is-collapsed", collapsed);
		els.collapseToggle.setAttribute(
			"aria-expanded",
			collapsed ? "false" : "true"
		);
		var label =
			(collapsed ? "Expand " : "Collapse ") + HEADING_LOWER;
		els.collapseToggle.setAttribute("aria-label", label);
		els.collapseToggle.title = label;
		scheduleHeight();
	}

	els.refresh.addEventListener("click", refresh);
	els.panelHeader.addEventListener("click", function (event) {
		var target = event.target;
		if (target && typeof target.closest === "function") {
			var control = target.closest(
				"button, input, select, textarea, a, label"
			);
			if (control && !control.classList.contains("collapse-toggle"))
				return;
		}
		setCollapsed(!state.collapsed);
	});
	if (els.filter) {
		els.filter.addEventListener("input", function () {
			state.filter = els.filter.value;
			renderAll();
		});
	}

	window.addEventListener("message", function (event) {
		if (event.source !== parentWindow) return;
		var data = event.data;
		if (!data || typeof data !== "object") return;
		if (
			data.id !== undefined &&
			data.method === undefined &&
			pending.has(data.id)
		) {
			var entry = pending.get(data.id);
			pending.delete(data.id);
			if (data.error) {
				entry.reject(
					new Error(
						data.error && data.error.message
							? data.error.message
							: "Request failed"
					)
				);
			} else {
				entry.resolve(data.result);
			}
			return;
		}
		if (data.method === "ui/notifications/tool-input") {
			applyToolInput(data.params);
			return;
		}
		if (data.method === "ui/notifications/tool-result") {
			try {
				adoptResult(data.params);
			} catch (error) {
				state.loading = false;
				showError(error && error.message ? error.message : String(error));
				renderAll();
			}
			return;
		}
		if (data.method === "ui/notifications/host-context-changed") {
			applyHostContext(data.params);
			return;
		}
		if (data.method === "ui/resource-teardown" && data.id !== undefined) {
			send({ jsonrpc: "2.0", id: data.id, result: {} });
		}
	});

	async function initialize() {
		try {
			var result = await request("ui/initialize", {
				protocolVersion: "2026-01-26",
				capabilities: {},
				clientInfo: {
					name: "environment-mcp-view",
					version: "0.1.0"
				}
			});
			applyHostContext(
				result && result.hostContext ? result.hostContext : {}
			);
		} catch (error) {
			showError(
				"Could not initialize the view: " +
					(error && error.message ? error.message : String(error))
			);
		}
		notify("ui/notifications/initialized", {});
		renderAll();
	}

	renderAll();
	initialize();
`;

export function createAppView(options: AppViewOptions): string {
	const title = escapeHtml(options.title);
	const eyebrow = escapeHtml(options.eyebrow);
	const heading = escapeHtml(options.heading);
	const headingLowerRaw = options.heading.toLowerCase();
	const headingLower = escapeHtml(headingLowerRaw);
	const filterBar = options.filterPlaceholder
		? `\t\t<div class="filter-bar" role="search">
\t\t\t<input id="filter" class="search" type="search" placeholder="${escapeHtml(options.filterPlaceholder)}" aria-label="${escapeHtml(options.filterLabel || options.filterPlaceholder)}" autocomplete="off" spellcheck="false">
\t\t</div>
`
		: "";
	const script = [
		`var TOOL_NAME = ${JSON.stringify(options.tool)};`,
		`var HEADING_LOWER = ${JSON.stringify(headingLowerRaw)};`,
		runtimeScript.replace("/*__VIEW_SCRIPT__*/", options.script.trim()),
	].join("\n");
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${baseCss}
${extraCss}
${options.extraCss || ""}
</style>
</head>
<body>
<div id="view">
\t<section id="panel" class="panel is-collapsed" aria-label="${heading}">
\t\t<header class="panel-header">
\t\t\t<button class="collapse-toggle" type="button" aria-expanded="false" aria-label="Expand ${headingLower}" title="Expand ${headingLower}" aria-controls="body">
\t\t\t\t<svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden="true">
\t\t\t\t\t<path d="M4.5 2.75 8 6l-3.5 3.25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
\t\t\t\t</svg>
\t\t\t</button>
\t\t\t<div class="header-main">
\t\t\t\t<div class="title-line">
\t\t\t\t\t<span class="eyebrow">${eyebrow}</span>
\t\t\t\t\t<h1 id="title">${heading}</h1>
\t\t\t\t\t<span id="state-chip" class="state-chip" hidden></span>
\t\t\t\t</div>
\t\t\t\t<div id="context-line" class="context-line"></div>
\t\t\t</div>
\t\t\t<div class="header-actions">
\t\t\t\t<button id="refresh" class="icon-button" type="button" aria-label="Refresh ${headingLower}" title="Refresh ${headingLower}">
\t\t\t\t\t<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
\t\t\t\t\t\t<path d="M13.25 8A5.25 5.25 0 1 1 11.7 4.24M13.25 2.5v2.6h-2.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
\t\t\t\t\t</svg>
\t\t\t\t</button>
\t\t\t</div>
\t\t</header>
${filterBar}\t\t<div id="error" class="error" role="alert" hidden></div>
\t\t<div id="body" class="panel-body">
\t\t\t<div id="metrics" class="metrics" aria-label="Summary" hidden></div>
\t\t\t<div id="notice" class="notice" role="status" hidden></div>
\t\t\t<div id="content" class="content"></div>
\t\t\t<div id="empty" class="empty" hidden>
\t\t\t\t<strong id="empty-title"></strong>
\t\t\t\t<div id="empty-detail" class="empty-detail"></div>
\t\t\t</div>
\t\t</div>
\t\t<footer class="footer">
\t\t\t<span id="footer-status" class="footer-status" role="status"></span>
\t\t\t<span id="footer-meta" class="footer-meta mono"></span>
\t\t</footer>
\t</section>
</div>
<script>
(function () {
\t"use strict";
${script}
})();
</script>
</body>
</html>
`;
}
