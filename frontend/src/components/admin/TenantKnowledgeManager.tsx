"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  AdminApiError,
  createTenantKnowledge,
  deleteTenantKnowledge
} from "@/services/admin-api";
import type { AdminKnowledgeDocument } from "@/types/admin";

const MIN_TITLE_LENGTH = 2;
const MAX_TITLE_LENGTH = 160;
const MIN_CONTENT_LENGTH = 10;
const MAX_CONTENT_LENGTH = 50000;

interface TenantKnowledgeManagerProps {
  tenantId: string;
  initialDocuments: AdminKnowledgeDocument[];
}

function formatDatePtBr(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

export function TenantKnowledgeManager({
  tenantId,
  initialDocuments
}: TenantKnowledgeManagerProps) {
  const router = useRouter();
  const [documents, setDocuments] = useState<AdminKnowledgeDocument[]>(initialDocuments);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if (trimmedTitle.length < MIN_TITLE_LENGTH || trimmedTitle.length > MAX_TITLE_LENGTH) {
      setErrorMessage(
        `Informe um título entre ${MIN_TITLE_LENGTH} e ${MAX_TITLE_LENGTH} caracteres.`
      );
      setSuccessMessage(null);
      return;
    }

    if (
      trimmedContent.length < MIN_CONTENT_LENGTH ||
      trimmedContent.length > MAX_CONTENT_LENGTH
    ) {
      setErrorMessage(
        `Informe o conteúdo entre ${MIN_CONTENT_LENGTH} e ${MAX_CONTENT_LENGTH} caracteres.`
      );
      setSuccessMessage(null);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const created = await createTenantKnowledge(tenantId, {
        title: trimmedTitle,
        content: trimmedContent
      });
      setDocuments((prev) => [created, ...prev]);
      setTitle("");
      setContent("");
      setSuccessMessage("Documento adicionado à base de conhecimento.");
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          router.push("/admin/login");
          return;
        }
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível adicionar o documento.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(documentId: string) {
    setDeletingId(documentId);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await deleteTenantKnowledge(tenantId, documentId);
      setDocuments((prev) => prev.filter((doc) => doc.id !== documentId));
      setConfirmDeleteId(null);
      setSuccessMessage("Documento removido com sucesso.");
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          router.push("/admin/login");
          return;
        }
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível remover o documento.");
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="knowledge-base-title">
      <div className="admin-card-header">
        <div>
          <h2 id="knowledge-base-title" className="admin-card-title">
            Base de Conhecimento ({documents.length})
          </h2>
          <p className="admin-card-subtitle">
            Cadastre textos sobre produtos, preços, horários e políticas para o agente consultar automaticamente.
          </p>
        </div>
      </div>

      <form className="admin-form" onSubmit={handleSubmit} noValidate>
        <div className="admin-field">
          <label htmlFor="knowledge-title" className="admin-label">
            Título do documento
          </label>
          <input
            id="knowledge-title"
            name="title"
            type="text"
            maxLength={MAX_TITLE_LENGTH}
            className="admin-input"
            placeholder="Ex.: Tabela de Preços e Horários"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="admin-field">
          <div className="admin-label-row">
            <label htmlFor="knowledge-content" className="admin-label">
              Conteúdo
            </label>
            <span className="admin-char-counter">
              {content.length} / {MAX_CONTENT_LENGTH}
            </span>
          </div>
          <textarea
            id="knowledge-content"
            name="content"
            rows={5}
            maxLength={MAX_CONTENT_LENGTH}
            className="admin-textarea"
            placeholder="Cole ou escreva as informações que o agente deve usar ao responder..."
            value={content}
            onChange={(event) => setContent(event.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        {errorMessage ? (
          <div className="admin-alert admin-alert-error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {successMessage ? (
          <div className="admin-alert admin-alert-success" role="status">
            {successMessage}
          </div>
        ) : null}

        <div className="admin-form-actions">
          <button
            type="submit"
            className="admin-button admin-button-primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Adicionando..." : "Adicionar documento"}
          </button>
        </div>
      </form>

      {documents.length === 0 ? (
        <p className="admin-empty-text">
          Nenhum documento cadastrado na base de conhecimento deste tenant.
        </p>
      ) : (
        <ul className="admin-list">
          {documents.map((doc) => (
            <li key={doc.id} className="admin-knowledge-item">
              <div className="admin-knowledge-header">
                <div className="admin-list-main">
                  <span className="admin-list-title">{doc.title}</span>
                  <span className="admin-list-meta">
                    {doc.chunkCount} {doc.chunkCount === 1 ? "trecho indexado" : "trechos indexados"} •{" "}
                    {formatDatePtBr(doc.createdAt)}
                  </span>
                </div>
                <div className="admin-list-actions">
                  {confirmDeleteId === doc.id ? (
                    <>
                      <button
                        type="button"
                        className="admin-button admin-button-danger"
                        onClick={() => void handleDelete(doc.id)}
                        disabled={deletingId === doc.id}
                      >
                        {deletingId === doc.id ? "Removendo..." : "Confirmar"}
                      </button>
                      <button
                        type="button"
                        className="admin-button admin-button-secondary"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingId === doc.id}
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="admin-button admin-button-secondary"
                      onClick={() => setConfirmDeleteId(doc.id)}
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>

              <details className="admin-knowledge-preview">
                <summary className="admin-knowledge-summary">
                  Visualizar conteúdo
                </summary>
                <p className="admin-knowledge-content">{doc.content}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
