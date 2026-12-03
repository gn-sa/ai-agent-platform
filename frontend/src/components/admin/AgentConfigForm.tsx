"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AGENT_TEMPLATES } from "@/lib/agent-templates";
import { AdminApiError, createAgent, updateAgent } from "@/services/admin-api";
import type {
  AdminAgent,
  AdminModelCatalogItem,
  AdminToolCatalogItem,
  AgentStatus
} from "@/types/admin";

const MAX_AGENT_NAME_LENGTH = 120;
const MAX_INSTRUCTIONS_LENGTH = 16000;

interface AgentConfigFormProps {
  tenantId: string;
  initialAgent: AdminAgent | null;
  models: AdminModelCatalogItem[];
  tools: AdminToolCatalogItem[];
}

function resolveDefaultModel(
  initialAgent: AdminAgent | null,
  models: AdminModelCatalogItem[]
): string {
  if (initialAgent) {
    return initialAgent.model;
  }

  const geminiModels = models.filter((m) => m.provider === "gemini");
  const firstAvailable = geminiModels.find((m) => m.available);
  if (firstAvailable) {
    return firstAvailable.id;
  }

  return geminiModels[0]?.id ?? "";
}

export function AgentConfigForm({
  tenantId,
  initialAgent,
  models,
  tools
}: AgentConfigFormProps) {
  const router = useRouter();
  const [agent, setAgent] = useState<AdminAgent | null>(initialAgent);
  const [name, setName] = useState(initialAgent?.name ?? "");
  const [status, setStatus] = useState<AgentStatus>(initialAgent?.status ?? "active");
  const [model, setModel] = useState(() => resolveDefaultModel(initialAgent, models));
  const [instructions, setInstructions] = useState(initialAgent?.instructions ?? "");
  const [allowedTools, setAllowedTools] = useState<string[]>(
    initialAgent?.allowedTools ?? []
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const geminiModels = models.filter((catalogModel) => catalogModel.provider === "gemini");
  const isEditMode = agent !== null;
  const hasCustomCurrentModel =
    model.length > 0 && !geminiModels.some((catalogModel) => catalogModel.id === model);

  function handleApplyTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    const template = AGENT_TEMPLATES.find((t) => t.id === templateId);
    if (!template) {
      return;
    }

    setInstructions(template.instructions);
    const availableToolNames = new Set(tools.map((t) => t.name));
    setAllowedTools(
      tools.length > 0
        ? template.allowedTools.filter((name) => availableToolNames.has(name))
        : [...template.allowedTools]
    );
  }

  function toggleTool(toolName: string) {
    setAllowedTools((prev) =>
      prev.includes(toolName)
        ? prev.filter((item) => item !== toolName)
        : [...prev, toolName]
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedInstructions = instructions.trim();
    const trimmedModel = model.trim();

    if (trimmedName.length === 0 || trimmedName.length > MAX_AGENT_NAME_LENGTH) {
      setErrorMessage(
        `Informe o nome do agente (1 a ${MAX_AGENT_NAME_LENGTH} caracteres).`
      );
      setSuccessMessage(null);
      return;
    }

    if (trimmedModel.length === 0) {
      setErrorMessage("Selecione um modelo de IA.");
      setSuccessMessage(null);
      return;
    }

    if (
      trimmedInstructions.length === 0 ||
      trimmedInstructions.length > MAX_INSTRUCTIONS_LENGTH
    ) {
      setErrorMessage(
        `Informe as instruções do agente (1 a ${MAX_INSTRUCTIONS_LENGTH} caracteres).`
      );
      setSuccessMessage(null);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (agent === null) {
        const created = await createAgent(tenantId, {
          name: trimmedName,
          status,
          model: trimmedModel,
          instructions: trimmedInstructions,
          allowedTools
        });
        setAgent(created);
        setName(created.name);
        setStatus(created.status);
        setModel(created.model);
        setInstructions(created.instructions);
        setAllowedTools(created.allowedTools);
        setSuccessMessage("Agente criado com sucesso.");
      } else {
        const updated = await updateAgent(tenantId, agent.id, {
          name: trimmedName,
          status,
          model: trimmedModel,
          instructions: trimmedInstructions,
          allowedTools
        });
        setAgent(updated);
        setName(updated.name);
        setStatus(updated.status);
        setModel(updated.model);
        setInstructions(updated.instructions);
        setAllowedTools(updated.allowedTools);
        setSuccessMessage("Configuração do agente salva com sucesso.");
      }
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          router.push("/admin/login");
          return;
        }
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível salvar a configuração do agente.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="agent-config-title">
      <div className="admin-card-header">
        <div>
          <h2 id="agent-config-title" className="admin-card-title">
            Configuração do Agente
          </h2>
          <p className="admin-card-subtitle">
            {isEditMode
              ? "Atualize instruções, modelo e ferramentas autorizadas para este tenant."
              : "Este tenant ainda não possui um agente configurado. Preencha os dados abaixo para criar."}
          </p>
        </div>
        <span className="admin-badge">
          {isEditMode ? "Modo edição" : "Novo agente"}
        </span>
      </div>

      <form className="admin-form" onSubmit={handleSubmit} noValidate>
        <div className="admin-field">
          <label htmlFor="agent-template" className="admin-label">
            Modelo de Agente (Template)
          </label>
          <select
            id="agent-template"
            className="admin-select"
            value={selectedTemplateId}
            onChange={(event) => handleApplyTemplate(event.target.value)}
            disabled={isSubmitting}
          >
            <option value="">Selecionar modelo pronto (opcional)...</option>
            {AGENT_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label} — {tpl.description}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-form-row">
          <div className="admin-field">
            <label htmlFor="agent-name" className="admin-label">
              Nome do agente
            </label>
            <input
              id="agent-name"
              name="name"
              type="text"
              maxLength={MAX_AGENT_NAME_LENGTH}
              className="admin-input"
              placeholder="Ex.: Assistente Comercial"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="admin-field">
            <label htmlFor="agent-status" className="admin-label">
              Status
            </label>
            <select
              id="agent-status"
              name="status"
              className="admin-select"
              value={status}
              onChange={(event) => setStatus(event.target.value as AgentStatus)}
              disabled={isSubmitting}
            >
              <option value="active">Ativo</option>
              <option value="inactive">Inativo</option>
            </select>
          </div>
        </div>

        <div className="admin-field">
          <label htmlFor="agent-model" className="admin-label">
            Modelo de IA
          </label>
          <select
            id="agent-model"
            name="model"
            className="admin-select"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            disabled={isSubmitting}
          >
            {geminiModels.length === 0 && !hasCustomCurrentModel ? (
              <option value="">Nenhum modelo disponível</option>
            ) : null}
            {hasCustomCurrentModel ? (
              <option value={model}>{model} (atual — fora do catálogo)</option>
            ) : null}
            {geminiModels.map((catalogModel) => (
              <option key={catalogModel.id} value={catalogModel.id}>
                {catalogModel.id} ({catalogModel.provider} —{" "}
                {catalogModel.available ? "Disponível" : "Indisponível"})
              </option>
            ))}
          </select>
        </div>

        <div className="admin-field">
          <div className="admin-label-row">
            <label htmlFor="agent-instructions" className="admin-label">
              Instruções
            </label>
            <span className="admin-char-counter">
              {instructions.length} / {MAX_INSTRUCTIONS_LENGTH}
            </span>
          </div>
          <textarea
            id="agent-instructions"
            name="instructions"
            rows={6}
            maxLength={MAX_INSTRUCTIONS_LENGTH}
            className="admin-textarea"
            placeholder="Descreva o papel, tom de voz e regras de atendimento do agente."
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <fieldset className="admin-fieldset">
          <legend className="admin-label">Ferramentas autorizadas</legend>
          {tools.length === 0 ? (
            <p className="admin-empty-text">
              Nenhuma ferramenta registrada no catálogo do servidor.
            </p>
          ) : (
            <div className="admin-tools-list">
              {tools.map((tool) => {
                const checked = allowedTools.includes(tool.name);
                return (
                  <label key={tool.name} className="admin-tool-item">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTool(tool.name)}
                      disabled={isSubmitting}
                    />
                    <span className="admin-tool-info">
                      <span className="admin-tool-name">{tool.name}</span>
                      <span className="admin-tool-desc">{tool.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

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
            {isSubmitting
              ? "Salvando..."
              : isEditMode
                ? "Salvar agente"
                : "Criar agente"}
          </button>
        </div>
      </form>
    </section>
  );
}
