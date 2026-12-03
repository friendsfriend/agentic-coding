import type { GitCommitDetail } from "./git-actions.ts";

const commitDiffLimit = 48 * 1024;
const commitResultLimit = 120 * 1024;

export function truncateGitText(value: string, maxBytes: number) {
	if (maxBytes <= 0) return { text: "", truncated: value.length > 0 };
	let end = Math.min(value.length, maxBytes);
	while (end > 0 && Buffer.byteLength(value.slice(0, end)) > maxBytes) end--;
	return { text: value.slice(0, end), truncated: end < value.length };
}

/** Bound the displayed diff and complete serialized capability result. */
export function boundGitCommitDetail(detail: GitCommitDetail): GitCommitDetail {
	const diff = truncateGitText(detail.diff, commitDiffLimit);
	return fitCommitDetail({
		...detail,
		diff: diff.text,
		truncated: detail.truncated || diff.truncated,
	});
}

function fitCommitDetail(detail: GitCommitDetail): GitCommitDetail {
	const size = () => Buffer.byteLength(JSON.stringify(result));
	if (Buffer.byteLength(JSON.stringify(detail)) <= commitResultLimit)
		return detail;
	const result: GitCommitDetail = { ...detail, diff: "", truncated: true };
	if (size() > commitResultLimit) {
		const files = detail.files;
		result.files = [];
		for (const file of files) {
			result.files = [...result.files, file];
			if (size() > commitResultLimit - 1024) {
				result.files = result.files.slice(0, -1);
				break;
			}
		}
	}
	if (size() > commitResultLimit) {
		const excess = size() - commitResultLimit;
		const bodyBudget = Math.max(
			0,
			Buffer.byteLength(detail.body) - excess - 256,
		);
		result.body = truncateGitText(detail.body, bodyBudget).text;
	}
	let budget = Math.max(0, commitResultLimit - size());
	while (budget > 0) {
		result.diff = truncateGitText(detail.diff, budget).text;
		if (size() <= commitResultLimit) break;
		budget = Math.floor(budget / 2);
	}
	if (size() > commitResultLimit) result.diff = "";
	return result;
}
