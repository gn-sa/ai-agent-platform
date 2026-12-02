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
