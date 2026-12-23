import { expect, test } from "bun:test";
import { chmod, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnVim } from "../../../src/features/vim/process.ts";

test("opens the cwd over a PTY and reports the editor exit", async () => {
	const directory = await realpath(
		await mkdtemp(join(tmpdir(), "opencode-vim-")),
	);
	const path = process.env.PATH;
	try {
		const editor = join(directory, "nvim");
		await Bun.write(
			editor,
			'#!/bin/sh\nprintf "workspace=%s argument=%s\\n" "$PWD" "$1"\nread input\nexit 7\n',
		);
		await chmod(editor, 0o700);
		process.env.PATH = directory;
		let output = "";
		let ready: (() => void) | undefined;
		const started = new Promise<void>((resolve) => {
			ready = resolve;
		});
		const child = spawnVim(directory, 40, 10, (bytes) => {
			output += new TextDecoder().decode(bytes);
			if (output.includes("argument=.")) ready?.();
		});
		try {
			await started;
			expect(output).toContain(`workspace=${directory}`);
			child.terminal?.write("quit\n");
			expect(await child.exited).toBe(7);
		} finally {
			child.kill();
			child.terminal?.close();
		}
	} finally {
		process.env.PATH = path;
		await rm(directory, { recursive: true, force: true });
	}
});
