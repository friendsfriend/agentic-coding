import { ControlledInput, type ControlledInputProps } from "./controlled-input";

export interface CommentInputProps
	extends Omit<ControlledInputProps, "value" | "onSubmit"> {
	draft: string;
	onSubmit: (draft: string) => void;
}

export function CommentInput(props: CommentInputProps) {
	return <ControlledInput {...props} value={props.draft} />;
}
