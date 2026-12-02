export class KnowledgeDocumentNotFoundError extends Error {
  constructor(documentId: string) {
    super(`Knowledge document not found: ${documentId}`);
    this.name = "KnowledgeDocumentNotFoundError";
  }
}
