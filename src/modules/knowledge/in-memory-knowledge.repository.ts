import { randomUUID } from "node:crypto";
import { extractSearchTerms, scoreChunkRelevance } from "./chunker.js";
import type {
  CreateKnowledgeDocumentInput,
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeRepository,
  RetrievedKnowledgeChunk
} from "./knowledge.types.js";

export class InMemoryKnowledgeRepository implements KnowledgeRepository {
  private readonly documentsById = new Map<string, KnowledgeDocument>();
  private readonly chunksByDocumentId = new Map<string, KnowledgeChunk[]>();

  async createDocumentWithChunks(
    tenantId: string,
    input: CreateKnowledgeDocumentInput,
    chunks: string[]
  ): Promise<KnowledgeDocument> {
    const now = new Date();
    const documentId = randomUUID();

    const doc: KnowledgeDocument = {
      id: documentId,
      tenantId,
      title: input.title,
      content: input.content,
      status: input.status ?? "active",
      chunkCount: chunks.length,
      createdAt: now,
      updatedAt: now
    };

    const chunkRecords: KnowledgeChunk[] = chunks.map((content, chunkIndex) => ({
      id: randomUUID(),
      tenantId,
      documentId,
      chunkIndex,
      content,
      createdAt: now
    }));

    this.documentsById.set(documentId, doc);
    this.chunksByDocumentId.set(documentId, chunkRecords);
    return doc;
  }

  async listDocumentsByTenant(tenantId: string): Promise<KnowledgeDocument[]> {
    return Array.from(this.documentsById.values())
      .filter((doc) => doc.tenantId === tenantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<boolean> {
    const doc = this.documentsById.get(documentId);
    if (!doc || doc.tenantId !== tenantId) {
      return false;
    }

    this.documentsById.delete(documentId);
    this.chunksByDocumentId.delete(documentId);
    return true;
  }

  async searchRelevantChunks(
    tenantId: string,
    query: string,
    limit: number
  ): Promise<RetrievedKnowledgeChunk[]> {
    const queryTerms = extractSearchTerms(query);
    if (queryTerms.length === 0 || limit <= 0) {
      return [];
    }

    const scored: RetrievedKnowledgeChunk[] = [];

    for (const doc of this.documentsById.values()) {
      if (doc.tenantId !== tenantId || doc.status !== "active") {
        continue;
      }

      const chunks = this.chunksByDocumentId.get(doc.id) ?? [];
      for (const chunk of chunks) {
        const score = scoreChunkRelevance(queryTerms, doc.title, chunk.content);
        if (score > 0) {
          scored.push({
            chunkId: chunk.id,
            documentId: doc.id,
            documentTitle: doc.title,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            score
          });
        }
      }
    }

    scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);
    return scored.slice(0, limit);
  }
}
