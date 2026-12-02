import type { OperationSubject } from "./operation.ts";
import type { OwnedResource } from "./owned-resource.ts";

/** Read-only controller-wide safety facts. This grants no cleanup authority;
 * controls still require the exact owning authenticated scope. */
export type ControllerSafetyInventory = {
	owned(): readonly OwnedResource[];
	operations(): readonly {
		id: string;
		scope: string;
		state: string;
		inspectionRequired: boolean;
		subject?: OperationSubject;
	}[];
	pending(): readonly { workspace?: string; scope?: string }[];
};
