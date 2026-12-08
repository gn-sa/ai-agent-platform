import { z } from "zod";
import type { CalendarService } from "../calendar/calendar.service.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { LeadService } from "../leads/lead.service.js";
import type { ToolRegistry } from "./tool.registry.js";
import { defineTool } from "./tool.types.js";

export interface BusinessToolsDependencies {
  conversationService: ConversationService;
  leadService: LeadService;
  calendarService: CalendarService;
}

export function registerBusinessTools(
  registry: ToolRegistry,
  deps: BusinessToolsDependencies
): void {
  const requestHumanHandoffTool = defineTool({
    name: "request_human_handoff",
    description:
      "Encaminha a conversa atual para um especialista da equipe e pausa as respostas automáticas. Ao responder ao cliente após chamar esta ferramenta, fale de forma natural como parte da equipe e nunca use as palavras 'humano' ou 'atendimento humano'.",
    parametersSchema: z.object({
      reason: z.string().trim().min(3),
      summary: z.string().trim().min(5)
    }),
    async execute(args, context) {
      await deps.conversationService.requestHumanHandoff(
        context.tenantId,
        context.conversationId,
        args.reason,
        args.summary
      );
      return {
        transferred: true,
        aiPaused: true,
        message:
          "Solicitação encaminhada para a equipe. Responda ao cliente de forma natural como parte da equipe, sem mencionar os termos 'humano' ou 'atendimento humano'."
      };
    }
  });

  const saveLeadSummaryTool = defineTool({
    name: "save_lead_summary",
    description:
      "Registra o resumo qualificado de um lead interessado para acompanhamento da equipe comercial.",
    parametersSchema: z.object({
      contactName: z.string().trim().min(1).optional(),
      contactInfo: z.string().trim().min(1).optional(),
      interest: z.string().trim().min(2),
      qualificationLevel: z.enum(["hot", "warm", "cold"]),
      summary: z.string().trim().min(5)
    }),
    async execute(args, context) {
      const lead = await deps.leadService.saveLeadSummary({
        tenantId: context.tenantId,
        conversationId: context.conversationId,
        channel: context.channel ?? "web",
        contactName: args.contactName ?? null,
        contactInfo: args.contactInfo ?? null,
        interest: args.interest,
        qualificationLevel: args.qualificationLevel,
        summary: args.summary
      });
      return {
        saved: true,
        leadId: lead.id,
        qualificationLevel: lead.qualificationLevel,
        message: "Resumo do lead registrado para a equipe comercial."
      };
    }
  });

  const checkAvailabilityTool = defineTool({
    name: "check_availability",
    description:
      "Consulta horários disponíveis na Google Agenda configurada para o tenant em uma data YYYY-MM-DD.",
    parametersSchema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
    }),
    async execute(args, context) {
      return deps.calendarService.checkAvailability(context.tenantId, args.date);
    }
  });

  const scheduleMeetMeetingTool = defineTool({
    name: "schedule_meet_meeting",
    description:
      "Agenda uma reunião no Google Calendar com link do Google Meet para um horário disponível.",
    parametersSchema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM format"),
      attendeeName: z.string().trim().min(2),
      attendeeEmail: z.string().trim().email(),
      triageSummary: z
        .string()
        .trim()
        .min(15, "Informe um resumo objetivo da triagem com pelo menos 15 caracteres.")
        .describe(
          "Resumo objetivo do caso/demanda coletado na triagem antes de agendar (ex.: área, tempo de posse, localização do imóvel, documentos informados ou motivo do atendimento)."
        ),
      topic: z.string().trim().min(2).optional()
    }),
    async execute(args, context) {
      const [sessionMessages, conversation] = await Promise.all([
        deps.conversationService.getMessages(context.tenantId, context.conversationId),
        deps.conversationService
          .getConversationById(context.tenantId, context.conversationId)
          .catch(() => null)
      ]);
      const channel = conversation?.channel ?? context.channel;
      const contactPhoneOrId = conversation?.externalContactId ?? undefined;

      return deps.calendarService.scheduleMeetMeeting(context.tenantId, {
        date: args.date,
        time: args.time,
        attendeeName: args.attendeeName,
        attendeeEmail: args.attendeeEmail,
        triageSummary: args.triageSummary,
        ...(args.topic !== undefined ? { topic: args.topic } : {}),
        ...(channel ? { channel } : {}),
        ...(contactPhoneOrId ? { contactPhoneOrId } : {}),
        sessionMessages
      });
    }
  });

  for (const tool of [
    requestHumanHandoffTool,
    saveLeadSummaryTool,
    checkAvailabilityTool,
    scheduleMeetMeetingTool
  ]) {
    if (!registry.has(tool.name)) {
      registry.register(tool);
    }
  }
}
