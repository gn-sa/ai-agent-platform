import { TenantInactiveError } from "../tenants/tenant.errors.js";
import type { TenantService } from "../tenants/tenant.service.js";
import { chunkKnowledgeText } from "./chunker.js";
import { KnowledgeDocumentNotFoundError } from "./knowledge.errors.js";
import type {
  CreateKnowledgeDocumentInput,
  KnowledgeDocument,
  KnowledgeRepository,
  RetrievedKnowledgeChunk
} from "./knowledge.types.js";

export class KnowledgeService {
  constructor(
    private readonly knowledgeRepository: KnowledgeRepository,
    private readonly tenantService: TenantService
  ) {}

  async listDocuments(tenantId: string): Promise<KnowledgeDocument[]> {
    await this.tenantService.getById(tenantId);
    return this.knowledgeRepository.listDocumentsByTenant(tenantId);
  }

  async createDocument(
    tenantId: string,
    input: CreateKnowledgeDocumentInput
  ): Promise<KnowledgeDocument> {
    await this.tenantService.getById(tenantId);
    const chunks = chunkKnowledgeText(input.content);
    return this.knowledgeRepository.createDocumentWithChunks(tenantId, input, chunks);
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<void> {
    await this.tenantService.getById(tenantId);
    const deleted = await this.knowledgeRepository.deleteDocument(tenantId, documentId);
    if (!deleted) {
      throw new KnowledgeDocumentNotFoundError(documentId);
    }
  }

  async retrieveContextForMessage(
    tenantId: string,
    message: string,
    limit = 4
  ): Promise<RetrievedKnowledgeChunk[]> {
    try {
      await this.tenantService.resolveById(tenantId);
    } catch (error) {
      if (error instanceof TenantInactiveError) {
        return [];
      }
      throw error;
    }

    return this.knowledgeRepository.searchRelevantChunks(tenantId, message, limit);
  }
}
