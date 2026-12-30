# Contratos

Uma empresa pode ter vários contratos, cada um com a sua frota e a sua equipe. Quem trabalha num contrato não vê os dados dos outros.

## Quem vê o quê

| Perfil | Vê | Onde se escolhe |
| --- | --- | --- |
| Administrador da empresa | Todos os contratos | — |
| Gestor e supervisor | Só os contratos marcados no login | Portal → Usuários |
| Motorista (aplicativo) | Só os veículos dos contratos do colaborador | Portal → Colaboradores |

O limite vale para frotas, veículos, inspeções, NCs (e tratativas), colaboradores, usuários, modelos de checklist, painel e relatórios. Um registro de outro contrato responde como inexistente (404), inclusive quando é pedido pelo id.

## Cadastros

- **Contratos** (Portal → Contratos, só o administrador): nome e cliente do contrato. Um contrato com frotas não pode ser excluído, só desativado. Contrato desativado some para gestores, supervisores e motoristas.
- **Frotas:** cada frota pertence a um contrato. Os veículos, as inspeções e as NCs seguem o contrato da frota. Mudar a frota de contrato move tudo junto.
- **Modelos de checklist:** valem em "todos os contratos" ou só nos contratos escolhidos. No aplicativo, o checklist só aparece para os veículos desses contratos, e a API recusa a inspeção de um modelo em veículo de outro contrato.
  - Só o administrador marca "todos os contratos".
  - Gestor só altera modelos que valem apenas nos contratos dele. Modelo compartilhado com outros contratos fica só para consulta.
- **Copiar modelo para outro contrato** (Modelos → Copiar): cria um modelo novo e independente, com as seções e os itens ativos do original, na versão 1 e como rascunho. O original não muda. O administrador copia qualquer modelo para qualquer contrato. O gestor copia os modelos que vê, inclusive os de "todos os contratos", mas só para os contratos dele.
- **Vínculos editados por gestor:** ele só marca ou desmarca os contratos dele. Os contratos que ele não vê continuam no cadastro, e ele não pode deixar o registro sem nenhum dos seus contratos.

## Empresa com um contrato só

Nada muda: as telas não pedem para escolher contrato e tudo entra no único contrato da empresa. A migração `20261121021024_work_fronts` cria a "Unidade principal" para quem não tinha nenhum contrato. Também vincula todos os colaboradores, gestores e supervisores aos contratos existentes e deixa os modelos valendo em todos.

## Como funciona na API

- `TenantInterceptor` calcula os contratos de quem está logado em cada requisição e guarda no contexto (`unitScope`). Administrador e super admin ficam sem escopo (veem tudo).
- A extensão do Prisma (`prisma.service.ts`) acrescenta o filtro do contrato em toda leitura, alteração e exclusão, como já fazia com a empresa (`common/unit-scope.ts`).
- Consultas em SQL direto (painel e relatórios) não passam pela extensão e usam os filtros `sql*InScope` de `common/unit-scope.ts`. Toda consulta nova em SQL direto precisa deles.
