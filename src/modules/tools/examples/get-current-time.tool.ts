import { z } from "zod";
import { defineTool } from "../tool.types.js";

const getCurrentTimeArgsSchema = z.object({
  format: z.enum(["iso", "unix"]).default("iso")
});

export const getCurrentTimeTool = defineTool({
  name: "get_current_time",
  description: "Returns the current server time in ISO 8601 or Unix timestamp format.",
  parametersSchema: getCurrentTimeArgsSchema,
  execute(args, context) {
    const now = new Date();

    return {
      tenantId: context.tenantId,
      conversationId: context.conversationId,
      format: args.format,
      value: args.format === "unix" ? Math.floor(now.getTime() / 1000) : now.toISOString()
    };
  }
});
