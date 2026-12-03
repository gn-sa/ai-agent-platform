import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Política de Privacidade | AI Agent Platform",
  description:
    "Política de privacidade sobre o uso da integração com o Google Calendar e Google Meet na plataforma."
};

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem 1rem",
        background: "#f4f6f8"
      }}
    >
      <article
        className="admin-card"
        style={{
          width: "100%",
          maxWidth: "760px",
          margin: 0,
          display: "flex",
          flexDirection: "column",
          gap: "1.25rem",
          lineHeight: 1.65,
          color: "#1e293b"
        }}
      >
        <header>
          <h1 className="admin-card-title" style={{ fontSize: "1.5rem" }}>
            Política de Privacidade
          </h1>
          <p className="admin-card-subtitle" style={{ marginTop: "0.35rem" }}>
            AI Agent Platform — Atendimento Virtual e Agendamento Automatizado
          </p>
        </header>

        <section>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 600, marginBottom: "0.4rem" }}>
            1. Uso das informações do Google Calendar
          </h2>
          <p>
            A plataforma utiliza a integração oficial com a API do Google Calendar
            exclusivamente para:
          </p>
          <ul style={{ paddingLeft: "1.25rem", marginTop: "0.4rem" }}>
            <li>
              Consultar horários livres e ocupados (disponibilidade) na agenda conectada;
            </li>
            <li>
              Criar eventos de agendamento solicitados expressamente pelos usuários durante o
              atendimento;
            </li>
            <li>
              Gerar links de videoconferência do Google Meet e enviar convites para os
              participantes informados.
            </li>
          </ul>
        </section>

        <section>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 600, marginBottom: "0.4rem" }}>
            2. Compartilhamento e proteção de dados
          </h2>
          <p>
            Não vendemos, alugamos nem compartilhamos seus dados do Google Calendar com
            terceiros para fins comerciais, publicitários ou de treinamento de modelos. As
            credenciais de acesso (tokens OAuth) são armazenadas de forma segura no servidor
            e utilizadas unicamente para executar as ações de agendamento autorizadas pela
            empresa titular da conta.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "1.05rem", fontWeight: 600, marginBottom: "0.4rem" }}>
            3. Revogação de acesso e controle do usuário
          </h2>
          <p>
            A autorização é voluntária e pode ser revogada a qualquer momento diretamente nas
            configurações de segurança e permissões da sua Conta Google (em{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#2563eb", textDecoration: "underline" }}
            >
              myaccount.google.com/permissions
            </a>
            ) ou solicitando a desconexão da agenda na plataforma.
          </p>
        </section>
      </article>
    </main>
  );
}
