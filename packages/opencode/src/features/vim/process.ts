export function spawnVim(
	cwd: string,
	cols: number,
	rows: number,
	data: (bytes: Uint8Array) => void,
) {
	return Bun.spawn(["nvim", "."], {
		cwd,
		env: { ...process.env, TERM: "xterm-256color" },
		terminal: {
			cols: Math.max(1, cols),
			rows: Math.max(1, rows),
			data: (_terminal, bytes) => data(bytes),
		},
	});
}
