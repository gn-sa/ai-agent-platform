export type KnowledgeDocumentStatus = "active" | "inactive";

export interface KnowledgeDocument {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  status: string;
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface KnowledgeChunk {
  id: string;
  tenantId: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  createdAt: Date;
}

export interface CreateKnowledgeDocumentInput {
  title: string;
  content: string;
  status?: KnowledgeDocumentStatus;
}

export interface RetrievedKnowledgeChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  content: string;
  score: number;
}

export interface KnowledgeRepository {
  createDocumentWithChunks(
    tenantId: string,
    input: CreateKnowledgeDocumentInput,
    chunks: string[]
  ): Promise<KnowledgeDocument>;
  listDocumentsByTenant(tenantId: string): Promise<KnowledgeDocument[]>;
  deleteDocument(tenantId: string, documentId: string): Promise<boolean>;
  searchRelevantChunks(
    tenantId: string,
    query: string,
    limit: number
  ): Promise<RetrievedKnowledgeChunk[]>;
}
