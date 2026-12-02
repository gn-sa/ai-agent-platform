import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import {
  ConversationClosedError,
  ConversationNotFoundError
} from "../conversations/conversation.errors.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { getCurrentTimeTool } from "./examples/get-current-time.tool.js";
import {
  InvalidToolContextError,
  ToolAlreadyRegisteredError,
  ToolExecutionError,
  ToolNotAuthorizedError,
  ToolNotFoundError,
  ToolValidationError
} from "./tool.errors.js";
import { ToolRegistry } from "./tool.registry.js";
import { ToolService } from "./tool.service.js";
import { defineTool } from "./tool.types.js";

function createTestSetup() {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService);
  const conversationRepository = new InMemoryConversationRepository();
  const messageRepository = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    tenantService,
    agentService
  );
  const registry = new ToolRegistry();
  const toolService = new ToolService(registry, conversationService, agentService);

  return { tenantService, agentService, conversationService, registry, toolService };
}

describe("Tools module", () => {
  it("should register tools and prevent duplicate names", () => {
    const registry = new ToolRegistry();

    registry.register(getCurrentTimeTool);

    expect(registry.has("get_current_time")).toBe(true);
    expect(registry.get("get_current_time")).toBe(getCurrentTimeTool);
    expect(registry.list()).toHaveLength(1);

    expect(() => registry.register(getCurrentTimeTool)).toThrow(
      ToolAlreadyRegisteredError
    );
  });

  it("should execute a registered tool with validated args and trusted context", async () => {
    const { tenantService, agentService, conversationService, registry, toolService } =
      createTestSetup();

    registry.register(getCurrentTimeTool);

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Agent A",
      instructions: "Help A",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });

    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const result = await toolService.execute({
      name: "get_current_time",
      rawArgs: { format: "unix" },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conversation.id
      }
    });

    expect(result).toMatchObject({
      tenantId: tenant.id,
      conversationId: conversation.id,
      format: "unix"
    });
    expect(typeof (result as { value: unknown }).value).toBe("number");
  });

  it("should reject unregistered tools, invalid arguments and wrap execution errors", async () => {
    const { tenantService, agentService, conversationService, registry, toolService } =
      createTestSetup();

    registry.register(getCurrentTimeTool);
    registry.register(
      defineTool({
        name: "failing_tool",
        description: "Always fails",
        parametersSchema: z.object({}),
        execute() {
          throw new Error("boom");
        }
      })
    );

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Agent A",
      instructions: "Help A",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time", "failing_tool"]
    });

    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const context = {
      tenantId: tenant.id,
      agentId: agent.id,
      conversationId: conversation.id
    };

    await expect(
      toolService.execute({
        name: "non_existent",
        rawArgs: {},
        context
      })
    ).rejects.toThrow(ToolNotAuthorizedError);

    await agentService.updateAgent(tenant.id, agent.id, {
      allowedTools: ["get_current_time", "failing_tool", "non_existent"]
    });

    await expect(
      toolService.execute({
        name: "non_existent",
        rawArgs: {},
        context
      })
    ).rejects.toThrow(ToolNotFoundError);

    await expect(
      toolService.execute({
        name: "get_current_time",
        rawArgs: { format: "invalid_format" },
        context
      })
    ).rejects.toThrow(ToolValidationError);

    await expect(
      toolService.execute({
        name: "failing_tool",
        rawArgs: {},
        context
      })
    ).rejects.toThrow(ToolExecutionError);
  });

  it("should prevent overriding trusted context via tool arguments and isolate tenants", async () => {
    const { tenantService, agentService, conversationService, registry, toolService } =
      createTestSetup();

    const inspectTool = defineTool({
      name: "inspect_context",
      description: "Returns received args and context",
      parametersSchema: z.object({
        query: z.string()
      }),
      execute(args, context) {
        return { args, context };
      }
    });

    registry.register(inspectTool);

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const tenantB = await tenantService.createTenant({
      id: "tenant-b",
      name: "Tenant B",
      slug: "tenant-b"
    });

    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A",
      model: "gpt-4o-mini",
      allowedTools: ["inspect_context"]
    });

    const conversationA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    // Argumentos tentando injetar tenantId/agentId/conversationId não sobrescrevem o contexto
    const output = (await toolService.execute({
      name: "inspect_context",
      rawArgs: {
        query: "status",
        tenantId: "tenant-b",
        agentId: "fake-agent",
        conversationId: "fake-conv"
      },
      context: {
        tenantId: tenantA.id,
        agentId: agentA.id,
        conversationId: conversationA.id
      }
    })) as { args: Record<string, unknown>; context: Record<string, unknown> };

    expect(output.args).toEqual({ query: "status" });
    expect(output.context).toEqual({
      tenantId: tenantA.id,
      agentId: agentA.id,
      conversationId: conversationA.id,
      channel: "web"
    });

    // Tenant B não pode executar ferramenta na conversa do Tenant A
    await expect(
      toolService.execute({
        name: "inspect_context",
        rawArgs: { query: "status" },
        context: {
          tenantId: tenantB.id,
          agentId: agentA.id,
          conversationId: conversationA.id
        }
      })
    ).rejects.toThrow(ConversationNotFoundError);

    // AgentId divergente do da conversa deve falhar
    await expect(
      toolService.execute({
        name: "inspect_context",
        rawArgs: { query: "status" },
        context: {
          tenantId: tenantA.id,
          agentId: "other-agent",
          conversationId: conversationA.id
        }
      })
    ).rejects.toThrow(InvalidToolContextError);

    // Conversa encerrada não deve executar ferramentas
    await conversationService.closeConversation(tenantA.id, conversationA.id);

    await expect(
      toolService.execute({
        name: "inspect_context",
        rawArgs: { query: "status" },
        context: {
          tenantId: tenantA.id,
          agentId: agentA.id,
          conversationId: conversationA.id
        }
      })
    ).rejects.toThrow(ConversationClosedError);
  });
});
