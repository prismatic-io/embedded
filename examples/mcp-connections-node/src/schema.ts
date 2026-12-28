import { z } from "zod";

export const connectionSchema = z.object({
  id: z.string().min(1).max(512),
  label: z.string().max(300),
  component: z.string().max(300),
  status: z.enum(["PENDING", "ACTIVE", "ERROR", "FAILED", "UNKNOWN"]),
  connect: z.object({
    allowed: z.boolean(),
    reason: z.string().max(100).nullable(),
  }),
});
export const listSchema = z.object({
  items: z.array(connectionSchema).max(100),
  truncated: z.boolean(),
});
export type ConnectionSummary = z.infer<typeof connectionSchema>;
