# AI Agent Platform

## Banco de dados e testes de integração

O projeto separa explicitamente o banco da aplicação do banco usado nos testes de integração PostgreSQL:

- **`DATABASE_URL`**: banco utilizado pela aplicação (`src/server.ts`) e pelas migrations de desenvolvimento/produção.
- **`TEST_DATABASE_URL`**: banco dedicado e isolado para os testes em `src/infra/db/postgres.integration.test.ts`, que executam limpeza de tabelas (`deleteMany`) antes de cada caso de teste.

### Configuração do banco de testes

1. Crie um banco exclusivo para testes no PostgreSQL (por exemplo, `ai_agent_platform_test`).
2. Aplique as migrations no banco de testes:
   ```bash
   DATABASE_URL="postgresql://usuario:senha@localhost:5432/ai_agent_platform_test?schema=public" npm run db:deploy
   ```
3. Configure `TEST_DATABASE_URL` no `.env` (sem apontar para o mesmo banco de `DATABASE_URL`):
   ```env
   TEST_DATABASE_URL=postgresql://usuario:senha@localhost:5432/ai_agent_platform_test?schema=public
   ```

### Comandos de teste

- **Somente testes unitários e HTTP** (não requer PostgreSQL):
  ```bash
  npm run test:unit
  ```
- **Somente testes de integração PostgreSQL** (exige `TEST_DATABASE_URL`):
  ```bash
  npm run test:integration
  ```
- **Suíte completa** (unitários + integração; falha se `TEST_DATABASE_URL` não estiver definida):
  ```bash
  npm test
  ```

## Deploy em Produção (Docker)

1. Configure as variáveis de ambiente em um arquivo `.env` na raiz (baseado em `.env.example`), definindo obrigatoriamente `ADMIN_API_KEY`, `CORS_ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL`, `ADMIN_FRONTEND_URL` e ao menos uma chave de IA (`GEMINI_API_KEY` ou `OPENAI_API_KEY`).
2. Opcionalmente, preencha as credenciais OAuth do Google Calendar (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`) e do Mercado Livre (`MELI_CLIENT_ID`, `MELI_CLIENT_SECRET`, `MELI_REDIRECT_URI`).
3. Suba a stack completa (`postgres`, `backend` com `prisma migrate deploy` automático e `frontend` Next.js):
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
4. A API estará disponível na porta `3000` e o painel administrativo/widget na porta `3001` (recomenda-se colocar um proxy reverso TLS como Nginx/Caddy/Traefik na frente em produção).
