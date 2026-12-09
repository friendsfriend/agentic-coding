import * as z from "zod/v4";
import { diagnosisSchema, failedActionSchema } from "./failure-guidance.ts";

export const notificationLimit = 128;
export const notificationLifetime = 10_000;
export const notificationSchema = z.object({
	id: z.string().max(128),
	app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	outcome: z.enum(["completed", "cancelled", "failed", "exited"]),
	expiresAt: z.number().optional(),
});
export const notificationDiagnosisFields = {
	diagnosis: diagnosisSchema.optional(),
	action: failedActionSchema.optional(),
};
export const notificationSnapshotSchema = z.object({
	rows: z
		.array(
			notificationSchema.extend({
				...notificationDiagnosisFields,
				acknowledgeable: z.boolean(),
				operationId: z.uuid().optional(),
				details: z.enum(["available", "expired", "private"]),
			}),
		)
		.max(notificationLimit),
	overflow: z.boolean(),
});
export type WorkspaceNotice = z.output<typeof notificationSchema>;
export type NotificationSignal =
	| { type: "changed" }
	| { type: "live"; notice: WorkspaceNotice };
