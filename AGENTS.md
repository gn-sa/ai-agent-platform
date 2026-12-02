
# AI Agent Platform

## Objetivo
Construir uma plataforma própria de agentes de IA,
reutilizável para diferentes clientes e canais de comunicação.

## Arquitetura
- Backend em Node.js e TypeScript.
- Fastify para API HTTP.
- OpenAI API para inteligência artificial.
- PostgreSQL para persistência.
- Arquitetura multi-tenant.
- Integrações desacopladas por adapters.

## Princípios
1. Cada cliente possui configurações isoladas.
2. Um agente pode funcionar em vários canais.
3. Os canais não devem conter regras de negócio da IA.
4. Ferramentas são executadas pelo backend.
5. Nunca confiar em informações de tenant enviadas
   livremente pelo visitante.
6. Não expor chaves de API no frontend.
7. Validar entradas e saídas.
8. Escrever testes para funcionalidades importantes.

## Regras de desenvolvimento
- Não instalar dependências sem justificativa.
- Não modificar arquivos sem analisar o contexto.
- Não criar funcionalidades que não foram solicitadas.
- Priorizar código simples e modular.
- Explicar as alterações realizadas.
- Executar testes após alterações.
- Atualizar a documentação quando necessário.
