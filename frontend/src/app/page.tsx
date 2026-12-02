export default function HomePage() {
  return (
    <main className="chat-page">
      <section className="chat-card" style={{ height: "auto", padding: "32px" }}>
        <h1 className="chat-title">AI Agent Platform</h1>
        <p className="chat-empty-subtitle" style={{ marginTop: "8px" }}>
          Acesse <code>/chat/[tenantSlug]</code> para iniciar um atendimento.
        </p>
      </section>
    </main>
  );
}
