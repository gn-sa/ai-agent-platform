import { describe, expect, it } from "vitest";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { chunkKnowledgeText } from "./chunker.js";
import { InMemoryKnowledgeRepository } from "./in-memory-knowledge.repository.js";
import { KnowledgeDocumentNotFoundError } from "./knowledge.errors.js";
import { KnowledgeService } from "./knowledge.service.js";

function createTestServices() {
  const tenantRepo = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepo);
  const knowledgeRepo = new InMemoryKnowledgeRepository();
  const knowledgeService = new KnowledgeService(knowledgeRepo, tenantService);

  return { tenantService, knowledgeService };
}

describe("Knowledge module", () => {
  it("should split long texts into deterministic overlapping chunks and keep short texts in 1 chunk", () => {
    expect(chunkKnowledgeText("Horário: 08h às 18h.")).toEqual([
      "Horário: 08h às 18h."
    ]);

    const paragraphA = "A".repeat(450) + ".";
    const paragraphB = "B".repeat(450) + ".";
    const longText = `${paragraphA}\n\n${paragraphB}`;

    const chunks = chunkKnowledgeText(longText, 700, 80);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.length > 0 && c.length <= 700)).toBe(true);
  });

  it("should isolate knowledge documents and search results strictly by tenant", async () => {
    const { tenantService, knowledgeService } = createTestServices();

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Clínica Alpha",
      slug: "clinica-alpha"
    });
    const tenantB = await tenantService.createTenant({
      id: "tenant-b",
      name: "Barbearia Beta",
      slug: "barbearia-beta"
    });

    await knowledgeService.createDocument(tenantA.id, {
      title: "Tabela de Preços",
      content: "Consulta odontológica custa R$ 150,00 com avaliação completa."
    });
    await knowledgeService.createDocument(tenantB.id, {
      title: "Tabela de Preços",
      content: "Corte masculino custa R$ 60,00 e barba R$ 40,00."
    });

    const resultsA = await knowledgeService.retrieveContextForMessage(
      tenantA.id,
      "Qual o preço da consulta odontológica?"
    );
    expect(resultsA).toHaveLength(1);
    expect(resultsA[0].content).toContain("R$ 150,00");

    const resultsB = await knowledgeService.retrieveContextForMessage(
      tenantB.id,
      "Qual o preço da consulta odontológica?"
    );
    expect(resultsB.every((r) => !r.content.includes("150,00"))).toBe(true);
  });

  it("should ignore inactive documents during retrieval and support document deletion", async () => {
    const { tenantService, knowledgeService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Loja A",
      slug: "loja-a"
    });

    const activeDoc = await knowledgeService.createDocument(tenant.id, {
      title: "Política de Troca",
      content: "Trocas podem ser realizadas em até 30 dias com nota fiscal.",
      status: "active"
    });
    await knowledgeService.createDocument(tenant.id, {
      title: "Promoção Antiga",
      content: "Desconto especial de 90% na Black Friday passada.",
      status: "inactive"
    });

    const inactiveSearch = await knowledgeService.retrieveContextForMessage(
      tenant.id,
      "Black Friday desconto"
    );
    expect(inactiveSearch).toEqual([]);

    const activeSearch = await knowledgeService.retrieveContextForMessage(
      tenant.id,
      "Qual a política de troca?"
    );
    expect(activeSearch).toHaveLength(1);
    expect(activeSearch[0].documentId).toBe(activeDoc.id);

    await knowledgeService.deleteDocument(tenant.id, activeDoc.id);
    await expect(knowledgeService.listDocuments(tenant.id)).resolves.toHaveLength(1);
    await expect(
      knowledgeService.deleteDocument(tenant.id, activeDoc.id)
    ).rejects.toThrow(KnowledgeDocumentNotFoundError);
  });
});
