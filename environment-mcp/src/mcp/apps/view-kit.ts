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
	--ct-text-strong: #2e3148;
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
	--ct-radius: 6px;
	--bg-base: var(--ct-base);
	--bg-weak: var(--ct-mantle);
	--bg-strong: var(--ct-crust);
	--surface-1: #e6e9ef;
	--surface-2: #dce0e8;
	--surface-hover: #dde1ea;
	--surface-selected: #d2d8e5;
	--border-weak: #ccd0da;
	--border-strong: #b8bccb;
	--text-base: var(--ct-text);
	--text-strong: var(--ct-text-strong);
	--text-weak: var(--ct-subtext0);
	--text-weaker: var(--ct-overlay0);
	--icon-weak: var(--ct-overlay0);
	--accent: var(--ct-lavender);
	--accent-subtle: rgba(53, 69, 168, 0.1);
	--status-success: var(--ct-green);
	--status-success-bg: rgba(15, 98, 16, 0.1);
	--status-danger: var(--ct-red);
	--status-danger-strong: #8a0a26;
	--status-danger-bg: rgba(168, 12, 46, 0.1);
	--status-warning: var(--ct-yellow);
	--status-warning-bg: rgba(127, 76, 0, 0.11);
	--status-info: #1d5d80;
	--status-info-bg: rgba(29, 93, 128, 0.1);
	--mauve-subtle: rgba(106, 47, 174, 0.1);
	color-scheme: light;
	font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
	font-size: 12px;
	line-height: 1.5;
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
		--ct-text-strong: #e6ebff;
		--ct-subtext1: #bac2de;
		--ct-subtext0: #a6adc8;
		--ct-overlay1: #9399b2;
		--ct-overlay0: #7f849c;
		--ct-lavender: #b4befe;
		--ct-green: #a6e3a1;
		--ct-yellow: #f9e2af;
		--ct-red: #f38ba8;
		--ct-mauve: #cba6f7;
		--ct-teal: #94e2d5;
		--surface-1: #232337;
		--surface-2: #313244;
		--surface-hover: #2a2a40;
		--surface-selected: #313244;
		--border-weak: #2e2e46;
		--border-strong: #45475a;
		--text-weaker: #7f849c;
		--icon-weak: #7f849c;
		--accent-subtle: rgba(180, 190, 254, 0.14);
		--status-success-bg: rgba(166, 227, 161, 0.12);
		--status-danger-strong: #f38ba8;
		--status-danger-bg: rgba(243, 139, 168, 0.12);
		--status-warning-bg: rgba(249, 226, 175, 0.12);
		--status-info: #89dceb;
		--status-info-bg: rgba(137, 220, 235, 0.12);
		--mauve-subtle: rgba(203, 166, 247, 0.12);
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
	--ct-text-strong: #e6ebff;
	--ct-subtext1: #bac2de;
	--ct-subtext0: #a6adc8;
	--ct-overlay1: #9399b2;
	--ct-overlay0: #7f849c;
	--ct-lavender: #b4befe;
	--ct-green: #a6e3a1;
	--ct-yellow: #f9e2af;
	--ct-red: #f38ba8;
	--ct-mauve: #cba6f7;
	--ct-teal: #94e2d5;
	--surface-1: #232337;
	--surface-2: #313244;
	--surface-hover: #2a2a40;
	--surface-selected: #313244;
	--border-weak: #2e2e46;
	--border-strong: #45475a;
	--text-weaker: #7f849c;
	--icon-weak: #7f849c;
	--accent-subtle: rgba(180, 190, 254, 0.14);
	--status-success-bg: rgba(166, 227, 161, 0.12);
	--status-danger-strong: #f38ba8;
	--status-danger-bg: rgba(243, 139, 168, 0.12);
	--status-warning-bg: rgba(249, 226, 175, 0.12);
	--status-info: #89dceb;
	--status-info-bg: rgba(137, 220, 235, 0.12);
	--mauve-subtle: rgba(203, 166, 247, 0.12);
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
	background: var(--bg-base);
}
body {
	color: var(--text-base);
	-webkit-font-smoothing: antialiased;
	text-rendering: optimizeLegibility;
}
.mono {
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
}
button {
	height: 24px;
	padding: 0 8px;
	border: 1px solid var(--border-weak);
	border-radius: 4px;
	background: var(--surface-1);
	color: var(--text-weak);
	font: inherit;
	font-size: 11px;
	cursor: pointer;
}
button:hover:not(:disabled) {
	background: var(--surface-hover);
	color: var(--text-base);
}
button:disabled {
	opacity: 0.45;
	cursor: default;
}
button:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 1px;
}
#view {
	padding: 6px;
	background: var(--bg-base);
}
.panel {
	display: flex;
	flex-direction: column;
	min-height: 0;
	background: var(--bg-base);
	border: 1px solid var(--border-weak);
	border-radius: var(--ct-radius);
	overflow: hidden;
}
.panel-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-shrink: 0;
	padding: 6px 8px;
	background: var(--surface-1);
	border-bottom: 1px solid var(--border-weak);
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
	width: 18px;
	height: 20px;
	padding: 0;
	flex-shrink: 0;
	border: 0;
	border-radius: 4px;
	background: transparent;
	color: var(--icon-weak);
	font-size: 10px;
	line-height: 1;
	cursor: pointer;
}
.collapse-toggle:hover:not(:disabled) {
	background: var(--surface-hover);
	color: var(--text-base);
}
.collapse-toggle:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 1px;
}
.collapse-glyph {
	display: inline-block;
	font-size: 11px;
	line-height: 1;
	transform-origin: center;
	transition: transform 120ms ease;
}
.collapse-toggle[aria-expanded="true"] .collapse-glyph {
	transform: rotate(90deg);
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
	gap: 2px;
	min-width: 0;
	flex: 1;
}
.title-line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.eyebrow {
	order: 2;
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 5px;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	font-weight: 500;
	letter-spacing: 0;
	line-height: 16px;
	text-transform: none;
	white-space: nowrap;
}
h1 {
	order: 1;
	margin: 0;
	color: var(--text-strong);
	font-size: 13px;
	font-weight: 600;
	line-height: 18px;
	overflow-wrap: anywhere;
}
.state-chip {
	order: 3;
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 5px;
	border: 0;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	font-weight: 500;
	line-height: 16px;
	white-space: nowrap;
}
.state-chip[data-tone="accent"] {
	color: var(--accent);
	background: var(--accent-subtle);
}
.state-chip[data-tone="success"] {
	color: var(--status-success);
	background: var(--status-success-bg);
}
.state-chip[data-tone="warning"] {
	color: var(--status-warning);
	background: var(--status-warning-bg);
}
.state-chip[data-tone="error"] {
	color: var(--status-danger);
	background: var(--status-danger-bg);
}
.context-line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 2px 10px;
	min-width: 0;
}
.context-line:empty {
	display: none;
}
.context-chip {
	display: inline-flex;
	align-items: baseline;
	gap: 4px;
	min-width: 0;
	padding: 0;
	border: 0;
	border-radius: 0;
	background: transparent;
	color: var(--text-weak);
	line-height: 15px;
}
.context-key {
	color: var(--text-weaker);
	font-size: 10px;
	font-weight: 500;
	letter-spacing: 0;
	line-height: 15px;
	text-transform: none;
}
.context-value {
	color: var(--text-weak);
	font-size: 11px;
	font-weight: 500;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.context-primary .context-value {
	color: var(--text-base);
}
.header-actions {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 4px;
	flex: 0 1 auto;
	min-width: 0;
}
.filter-bar {
	display: flex;
	align-items: center;
	flex-shrink: 0;
	padding: 6px 8px;
	background: var(--bg-base);
	border-bottom: 1px solid var(--border-weak);
}
.search {
	flex: 1;
	width: 100%;
	min-width: 0;
	height: 26px;
	padding: 0 8px;
	border: 1px solid var(--border-weak);
	border-radius: 4px;
	background: var(--surface-1);
	color: var(--text-base);
	font: inherit;
	font-size: 12px;
	line-height: 16px;
	-webkit-appearance: none;
	appearance: none;
}
.search::placeholder {
	color: var(--text-weaker);
}
.search:focus {
	outline: 2px solid var(--accent);
	outline-offset: 1px;
	border-color: var(--accent);
}
.search::-webkit-search-cancel-button {
	cursor: pointer;
}
.icon-button {
	width: 24px;
	height: 24px;
	padding: 0;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	border: 0;
	border-radius: 4px;
	background: transparent;
	color: var(--icon-weak);
	cursor: pointer;
}
.icon-button:hover:not(:disabled) {
	background: var(--surface-hover);
	color: var(--text-base);
}
.icon-button:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 1px;
}
.icon-button:disabled {
	opacity: 0.45;
	cursor: default;
}
.error,
.notice {
	margin: 6px 8px 0;
	padding: 5px 8px;
	border: 1px solid var(--status-danger);
	border-radius: 4px;
	background: var(--status-danger-bg);
	color: var(--status-danger);
	font-size: 11px;
	line-height: 16px;
	overflow-wrap: anywhere;
	flex-shrink: 0;
}
.notice {
	margin: 0;
	border-color: var(--status-warning);
	background: var(--status-warning-bg);
	color: var(--status-warning);
	font-size: 11px;
	line-height: 16px;
}
.panel-body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	min-height: 0;
	flex: 1 1 auto;
	padding: 8px;
	overflow-y: auto;
	scrollbar-width: thin;
	scrollbar-color: var(--border-strong) transparent;
}
.panel-body::-webkit-scrollbar {
	width: 8px;
}
.panel-body::-webkit-scrollbar-thumb {
	background: var(--border-strong);
	border-radius: 999px;
}
.panel-body::-webkit-scrollbar-track {
	background: transparent;
}
.metrics {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 2px 12px;
	padding: 0 2px;
}
.metric {
	--tone: var(--text-weak);
	display: inline-flex;
	align-items: baseline;
	gap: 4px;
	min-width: 0;
	padding: 0;
	border: 0;
	border-radius: 0;
	background: transparent;
}
.metric[data-tone="accent"] {
	--tone: var(--accent);
}
.metric[data-tone="success"] {
	--tone: var(--status-success);
}
.metric[data-tone="warning"] {
	--tone: var(--status-warning);
}
.metric[data-tone="error"] {
	--tone: var(--status-danger);
}
.metric-value {
	color: var(--tone);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 12px;
	font-weight: 600;
	line-height: 16px;
	font-variant-numeric: tabular-nums;
}
.metric-label {
	color: var(--text-weaker);
	font-size: 10px;
	line-height: 15px;
}
.section {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}
.section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
	padding: 0 2px;
}
.section-title {
	margin: 0;
	color: var(--text-strong);
	font-size: 12px;
	font-weight: 600;
	line-height: 17px;
}
.section-meta {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 5px;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	line-height: 16px;
	white-space: nowrap;
}
.section-meta:empty {
	display: none;
}
.items {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
	padding: 4px;
	background: var(--bg-weak);
	border: 1px solid var(--border-weak);
	border-radius: 6px;
}
.item {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	padding: 4px 6px;
	border: 0;
	border-radius: 4px;
	background: transparent;
}
.item:hover {
	background: var(--surface-hover);
}
.item-main {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	flex: 1;
}
.item-title {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 5px;
	min-width: 0;
}
.app-name {
	color: var(--text-base);
	font-size: 12px;
	font-weight: 500;
	line-height: 17px;
	overflow-wrap: anywhere;
}
.kind-badge {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 5px;
	border: 0;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	font-weight: 500;
	line-height: 16px;
	white-space: nowrap;
}
.kind-badge[data-tone="accent"] {
	color: var(--accent);
	background: var(--accent-subtle);
}
.kind-badge[data-tone="success"] {
	color: var(--status-success);
	background: var(--status-success-bg);
}
.kind-badge[data-tone="mauve"] {
	color: var(--ct-mauve);
	background: var(--mauve-subtle);
}
.kind-badge[data-tone="warning"] {
	color: var(--status-warning);
	background: var(--status-warning-bg);
}
.kind-badge[data-tone="error"] {
	color: var(--status-danger);
	background: var(--status-danger-bg);
}
.item-sub {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 1px 6px;
	color: var(--text-weak);
	font-size: 11px;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.meta-sep {
	color: var(--border-strong);
}
.field-label {
	color: var(--text-weaker);
	font-size: 10px;
	font-weight: 500;
	letter-spacing: 0;
	line-height: 15px;
	text-transform: none;
}
.muted-text {
	color: var(--text-weaker);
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
	padding: 0 5px;
	border: 0;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.leases {
	display: flex;
	flex-direction: column;
	gap: 3px;
	margin-top: 1px;
}
.lease-heading {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 5px;
}
.lease-list {
	display: flex;
	flex-direction: column;
	gap: 1px;
}
.lease {
	display: flex;
	flex-direction: column;
	gap: 1px;
	padding: 3px 0;
	border: 0;
	border-radius: 4px;
	background: transparent;
}
.lease-main {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 5px;
	min-width: 0;
}
.lease-target {
	color: var(--text-base);
	font-size: 11px;
	font-weight: 500;
	line-height: 16px;
	overflow-wrap: anywhere;
}
.lease-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 1px 8px;
	color: var(--text-weak);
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
	gap: 8px;
	flex-shrink: 0;
	padding: 4px 8px;
	background: var(--bg-weak);
	border-top: 1px solid var(--border-weak);
}
.footer-status {
	min-width: 0;
	color: var(--text-weaker);
	font-size: 10px;
	line-height: 15px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.footer-status:empty {
	display: none;
}
.footer-meta {
	flex-shrink: 0;
	color: var(--text-weaker);
	font-size: 10px;
	line-height: 15px;
	white-space: nowrap;
}
.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 2px;
	margin: auto 0;
	padding: 20px 10px;
	text-align: center;
}
.empty strong {
	color: var(--text-weak);
	font-size: 12px;
	font-weight: 500;
}
.empty-detail {
	max-width: 440px;
	color: var(--text-weaker);
	font-size: 11px;
	line-height: 16px;
}
@media (max-width: 700px) {
	.panel-header {
		padding: 6px 8px;
	}
	.filter-bar {
		padding: 6px 8px;
	}
	.error {
		margin: 6px 8px 0;
	}
	.panel-body {
		padding: 8px;
	}
	.footer {
		padding: 4px 8px;
	}
	.item {
		padding: 4px 6px;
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
	gap: 8px;
	min-width: 0;
}
.table-wrap {
	overflow-x: auto;
	border: 1px solid var(--border-weak);
	border-radius: 6px;
	background: var(--bg-weak);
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
	padding: 4px 6px;
	background: var(--bg-weak);
	border-bottom: 1px solid var(--border-weak);
	color: var(--text-weaker);
	font-size: 10px;
	font-weight: 600;
	letter-spacing: 0;
	text-align: left;
	text-transform: none;
	white-space: nowrap;
}
.data td {
	padding: 4px 6px;
	border-bottom: 1px solid var(--border-weak);
	color: var(--text-base);
	vertical-align: top;
	overflow-wrap: anywhere;
}
.data tr:last-child td {
	border-bottom: 0;
}
.code-block {
	margin: 0;
	padding: 6px 8px;
	border: 1px solid var(--border-weak);
	border-radius: 4px;
	background: var(--bg-base);
	color: var(--text-base);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	line-height: 1.55;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}
.code-block.diff {
	padding: 2px 0;
	white-space: pre;
	overflow-x: auto;
	font-size: 11px;
	line-height: 18px;
}
.diff-line {
	display: flex;
	align-items: baseline;
	gap: 8px;
	min-width: max-content;
	padding: 0 8px;
}
.diff-number {
	flex: 0 0 auto;
	min-width: 4ch;
	text-align: right;
	color: var(--text-weaker);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	user-select: none;
}
.diff-code {
	flex: 1 1 auto;
	white-space: pre;
	color: inherit;
}
.diff-add {
	color: var(--status-success);
	background: var(--status-success-bg);
}
.diff-del {
	color: var(--status-danger-strong);
	background: var(--status-danger-bg);
}
.diff-hunk {
	color: var(--text-weak);
	background: var(--surface-2);
}
.diff-meta {
	color: var(--text-weaker);
}
.body-text {
	margin: 0;
	color: var(--text-base);
	font-size: 11px;
	line-height: 1.55;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}
.kv {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: 2px 8px;
	margin: 0;
	font-size: 11px;
	line-height: 16px;
}
.kv dt {
	color: var(--text-weaker);
	font-size: 10px;
	font-weight: 500;
	letter-spacing: 0;
	text-transform: none;
}
.kv dd {
	margin: 0;
	color: var(--text-base);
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
	gap: 4px;
	min-width: 0;
}
.row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 5px;
	min-width: 0;
}
.mono-wrap {
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	overflow-wrap: anywhere;
}
.nested {
	padding: 3px 0 3px 8px;
	border: 0;
	border-left: 1px solid var(--border-weak);
	border-radius: 0;
	background: transparent;
}
.nested .nested {
	background: transparent;
}
.divider {
	height: 1px;
	background: var(--border-weak);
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
		els.panel.style.maxHeight = Math.max(0, Math.floor(limit - 12)) + "px";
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
			row.appendChild(element("span", "muted-text", "None recorded"));
			parent.appendChild(row);
			return row;
		}
		clean.forEach(function (part, index) {
			if (index > 0) row.appendChild(element("span", "meta-sep", "\u00b7"));
			if (typeof part === "string") {
				row.appendChild(element("span", "meta-value", part));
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
		var normalized = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
		var lines = normalized ? normalized.split("\n") : [];
		var tokens = queryTokens(query || "");
		var rows = [];
		var oldLine = 0;
		var newLine = 0;
		var oldRemaining = 0;
		var newRemaining = 0;
		lines.forEach(function (line) {
			var header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
			if (header) {
				oldLine = Number(header[1]);
				newLine = Number(header[3]);
				oldRemaining = Number(header[2] === undefined ? 1 : header[2]);
				newRemaining = Number(header[4] === undefined ? 1 : header[4]);
				rows.push({
					line: line,
					className: "diff-hunk",
					oldNumber: null,
					newNumber: null
				});
				return;
			}
			if ((oldRemaining > 0 || newRemaining > 0) && /^[ +-]/.test(line)) {
				var includeOld = line.charAt(0) !== "+";
				var includeNew = line.charAt(0) !== "-";
				var oldNumber = includeOld ? oldLine++ : null;
				var newNumber = includeNew ? newLine++ : null;
				if (includeOld) oldRemaining -= 1;
				if (includeNew) newRemaining -= 1;
				rows.push({
					line: line,
					className:
						line.charAt(0) === "+"
							? "diff-add"
							: line.charAt(0) === "-"
								? "diff-del"
								: "",
					oldNumber: oldNumber,
					newNumber: newNumber
				});
				return;
			}
			rows.push({
				line: line,
				className: "diff-meta",
				oldNumber: null,
				newNumber: null
			});
		});
		var filtered = tokens.length
			? rows.filter(function (row) {
					var lower = row.line.toLowerCase();
					return tokens.every(function (token) {
						return lower.indexOf(token) !== -1;
					});
				})
			: rows;
		if (!filtered.length) {
			filtered = [{
				line: raw && tokens.length ? "No diff lines match this filter." : "No diff recorded.",
				className: "diff-meta",
				oldNumber: null,
				newNumber: null
			}];
		}
		filtered.forEach(function (row) {
			var span = element(
				"span",
				"diff-line" + (row.className ? " " + row.className : "")
			);
			var oldNode = element(
				"span",
				"diff-number",
				row.oldNumber === null ? "" : String(row.oldNumber)
			);
			oldNode.setAttribute("aria-hidden", "true");
			var newNode = element(
				"span",
				"diff-number",
				row.newNumber === null ? "" : String(row.newNumber)
			);
			newNode.setAttribute("aria-hidden", "true");
			span.appendChild(oldNode);
			span.appendChild(newNode);
			span.appendChild(element("span", "diff-code", row.line || " "));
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
				<span class="collapse-glyph" aria-hidden="true">\u25b8</span>
			</button>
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
