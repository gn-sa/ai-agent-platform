import type { PrismaClient } from "../../generated/prisma/client.js";
import { extractSearchTerms, scoreChunkRelevance } from "./chunker.js";
import type {
  CreateKnowledgeDocumentInput,
  KnowledgeDocument,
  KnowledgeRepository,
  RetrievedKnowledgeChunk
} from "./knowledge.types.js";

export class PrismaKnowledgeRepository implements KnowledgeRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createDocumentWithChunks(
    tenantId: string,
    input: CreateKnowledgeDocumentInput,
    chunks: string[]
  ): Promise<KnowledgeDocument> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.knowledgeDocument.create({
        data: {
          tenantId,
          title: input.title,
          content: input.content,
          status: input.status ?? "active",
          chunkCount: chunks.length
        }
      });

      if (chunks.length > 0) {
        await tx.knowledgeChunk.createMany({
          data: chunks.map((content, chunkIndex) => ({
            tenantId,
            documentId: created.id,
            chunkIndex,
            content
          }))
        });
      }

      return created;
    });
  }

  async listDocumentsByTenant(tenantId: string): Promise<KnowledgeDocument[]> {
    return this.prisma.knowledgeDocument.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" }
    });
  }

  async deleteDocument(tenantId: string, documentId: string): Promise<boolean> {
    const result = await this.prisma.knowledgeDocument.deleteMany({
      where: {
        id: documentId,
        tenantId
      }
    });

    return result.count > 0;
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

    const rows = await this.prisma.knowledgeChunk.findMany({
      where: {
        tenantId,
        document: {
          status: "active"
        }
      },
      include: {
        document: {
          select: {
            title: true
          }
        }
      }
    });

    const scored: RetrievedKnowledgeChunk[] = [];
    for (const row of rows) {
      const score = scoreChunkRelevance(queryTerms, row.document.title, row.content);
      if (score > 0) {
        scored.push({
          chunkId: row.id,
          documentId: row.documentId,
          documentTitle: row.document.title,
          chunkIndex: row.chunkIndex,
          content: row.content,
          score
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);
    return scored.slice(0, limit);
  }
}
