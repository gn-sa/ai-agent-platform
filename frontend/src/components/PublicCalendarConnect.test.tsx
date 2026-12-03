import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicCalendarConnect } from "./PublicCalendarConnect";
import * as calendarConnectApi from "@/services/calendar-connect-api";

describe("PublicCalendarConnect", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("should render Google OAuth authorization instructions above the connect button when token is valid", async () => {
    vi.spyOn(calendarConnectApi, "getPublicCalendarConnectStatus").mockResolvedValue({
      tenantName: "Nelo Advocacia",
      slug: "nelo-advocacia",
      connected: false,
      connectedEmail: null
    });

    render(<PublicCalendarConnect slug="nelo-advocacia" token="valid-token" />);

    await waitFor(() => {
      expect(screen.getByText("Nelo Advocacia")).toBeInTheDocument();
    });

    expect(screen.getByText("Como autorizar na tela do Google")).toBeInTheDocument();
    expect(
      screen.getByText(/Na próxima tela, o Google exibirá um aviso padrão de integração nova/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Avançado")).toBeInTheDocument();
    expect(screen.getByText("Acessar Atendimento & Agenda IA")).toBeInTheDocument();
    expect(screen.getByText("Google Agenda")).toBeInTheDocument();
    expect(screen.getByText("Continuar")).toBeInTheDocument();
    expect(
      screen.getByText(
        /O acesso é utilizado exclusivamente para consultar horários livres e criar agendamentos com link do Google Meet/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Conectar Google Calendar" })
    ).toBeInTheDocument();
  });

  it("should show error message and hide guide when token is missing", () => {
    render(<PublicCalendarConnect slug="nelo-advocacia" />);

    expect(
      screen.getByText(/Link incompleto ou inválido/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Como autorizar na tela do Google")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Conectar Google Calendar/i })
    ).not.toBeInTheDocument();
  });
});
