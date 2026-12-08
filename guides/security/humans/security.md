<!-- Par LLM: ../LLMs/security.md — mantenha ambos sincronizados. -->

---
title: "Segurança essencial: front-end, API e Docker"
subtitle: "Guia para devs Node.js e TypeScript: o essencial da OWASP, do Docker, do Node.js e da MDN, em português e com código que você pode copiar"
author: Newton Lomar
date: dezembro de 2026
lang: pt-BR
---

::: dedication
Este guia é um agradecimento a quem doou para a **Festa das Crianças**, evento comunitário que minha família realiza há 39 anos na Ilha do Governador (RJ). Cada doação ajuda a manter a festa de pé. Espero que este material devolva um pouco desse carinho em forma de conhecimento útil.

Site da festa: [https://festadascriancas.org](https://festadascriancas.org)

Licença: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pt-br). Você pode copiar, adaptar e redistribuir, desde que cite a autoria.
:::

# Como usar este guia

Este guia reúne o mínimo que todo dev Node.js e TypeScript deveria aplicar em **front-end, API, banco de dados, containers, dependências, segredos e logs**. Cada regra é curta e, quando faz diferença, vem com um exemplo de antes e depois.

Você vai ver etiquetas como `[OWASP]`, `[Docker]`, `[Node.js]`, `[MDN]`, `[npm]` e `[GitHub]`. Elas indicam **quem recomenda aquilo** nas páginas que li. Quando não há etiqueta, é conselho geral meu.

::: note
Os exemplos usam as mesmas bibliotecas do repositório *ready-for-production-nodejs*: Express 5, Helmet, Zod 4, pino e `pg`. Onde o repositório já aplica a regra, a seção 9 mostra o arquivo. Onde ainda não aplica, eu digo.
:::

::: warning
Segurança não é um produto que se instala: é um conjunto de camadas. Nenhuma regra isolada protege sozinha, e este guia não substitui uma revisão de segurança de verdade em sistemas críticos.
:::

# Resumo em 1 página

::: checklist
- **Front-end:** deixe o framework escapar a saída; nunca use `innerHTML` com dado de usuário.
- **Front-end:** não guarde token de sessão em `localStorage`; use cookie `HttpOnly; Secure; SameSite`.
- **Front-end:** CSP com nonce (comece em Report-Only), sem JS inline e sem `eval`.
- **Front-end:** CORS com lista exata de origens, nunca `*` com credenciais.
- **API:** valide toda entrada com schema (Zod), com limite de tamanho e de `Content-Type`.
- **API:** autorize **cada acesso a objeto** (dono) e **cada função** (papel), não só o login.
- **API:** aceite só os campos esperados e devolva só os campos necessários.
- **API:** limite tentativas (rate limit) em login e recuperação de senha; erros genéricos, sem stack trace.
- **Banco:** só consultas parametrizadas; usuário da aplicação sem superpoderes.
- **Docker:** imagem pequena com versão fixa, multi-stage, `USER node`, sem segredo em `ENV` ou `ARG`.
- **Docker:** `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, portas em `127.0.0.1`.
- **Dependências:** lockfile, `npm ci --ignore-scripts`, `npm audit` no CI, desconfie de pacote novo.
- **CI:** actions fixadas por SHA e `permissions: contents: read`.
- **Segredos:** fora do código e da imagem; se vazou, **revogue e rotacione primeiro**.
- **Logs:** estruturados, com redação de tokens, cookies e senhas; registre eventos de segurança.
:::

# 1. Modelo mental

## 1.1 Defesa em profundidade

Nenhum controle é perfeito. Por isso a OWASP trata segurança como **camadas**: se o escape falha, a CSP segura; se a CSP falha, o cookie `HttpOnly` limita o dano; se o servidor é invadido, o container sem privilégios limita o estrago `[OWASP]`.

Pense assim em cada decisão: "se esta proteção falhar, o que ainda está de pé?"

## 1.2 Fronteiras de confiança

Uma **fronteira de confiança** é todo ponto onde dados cruzam de um lado menos confiável para um mais confiável. Tudo que cruza uma fronteira precisa ser validado ou codificado na entrada ou na saída.

| Fronteira | O que cruza | O que fazer |
|---|---|---|
| Browser para API | Body, query, headers, cookies | Validar com schema, autorizar, limitar tamanho |
| API para banco | Valores vindos do usuário | Consulta parametrizada |
| API para HTML/browser | Dado do usuário exibido | Escapar conforme o contexto |
| API para serviços externos | URLs, respostas de terceiros | Tratar resposta como dado não confiável |
| Código para imagem Docker | Dependências, segredos | Lockfile, scan, nenhum segredo na imagem |

::: security
**Regra de ouro:** tudo que vem de fora é entrada não confiável, incluindo headers, cookies, nomes de arquivo e a resposta de APIs de terceiros. A validação por allowlist (aceitar só o que se espera) é preferível a listas de proibições `[OWASP]`.
:::

## 1.3 Mapa: Top 10 e o que cobrimos

A lista **OWASP Top 10:2025** (a página da OWASP chama de "2025 version" e não declara explicitamente que é a edição final; confira o estado atual) traz, entre outras, estas categorias `[OWASP]`:

| Categoria | Onde aparece neste guia |
|---|---|
| A01 Broken Access Control | API (seção 3) |
| A02 Security Misconfiguration | Docker e headers (seções 2 e 5) |
| A03 Software Supply Chain Failures | npm e CI (seção 6) |
| A05 Injection | XSS (seção 2), SQL (seção 4) |
| A07 Authentication Failures | Senhas e sessão (seção 3) |
| A09 Security Logging and Alerting Failures | Logs (seção 8) |
| A10 Mishandling of Exceptional Conditions | Erros e `uncaughtException` (seção 3) |

Para APIs há a lista própria **OWASP API Security Top 10 2023** `[OWASP]`: API1 BOLA, API3 propriedades de objeto (*mass assignment* e excesso de dados), API4 consumo irrestrito de recursos, API5 autorização por função, API7 SSRF, entre outras.

# 2. Front-end

## 2.1 Evite XSS: escape e sinks seguros

*Cross-Site Scripting* (XSS) acontece quando dado do usuário vira código no browser. A OWASP não indica uma técnica única: use camadas `[OWASP]`.

- Use o **auto-escape** do framework e desconfie das saídas de emergência, como `dangerouslySetInnerHTML` `[OWASP]`.
- Prefira *sinks* seguros: `textContent` em vez de `innerHTML` `[OWASP]`.
- Não coloque dados dentro de `<script>`, `<style>`, comentários ou handlers inline `[OWASP]`.

::: compare
::: bad
**Dado do usuário vira HTML**

```ts
const nome = new URLSearchParams(location.search).get('nome') ?? '';
document.querySelector('#saudacao')!.innerHTML = `Olá, ${nome}`;
// ?nome=<img src=x onerror=alert(1)>  executa JavaScript
```
:::
::: good
**Dado do usuário vira texto**

```ts
const nome = new URLSearchParams(location.search).get('nome') ?? '';
document.querySelector('#saudacao')!.textContent = `Olá, ${nome}`;
```
:::
:::

## 2.2 Se precisar mesmo de HTML do usuário

Editores de texto rico e comentários com formatação exigem HTML. Nesse caso passe o conteúdo por um sanitizador mantido, como o **DOMPurify**, e **não altere o resultado depois** `[OWASP]`.

```tsx
import DOMPurify from 'dompurify';

export function Comentario({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
}
```

::: tip
Onde o browser suporta, **Trusted Types** (`require-trusted-types-for 'script'`) força que os *sinks* perigosos só aceitem valores sanitizados `[OWASP]`.
:::

## 2.3 Cookies e sessão no browser

Não guarde token de sessão em `localStorage` ou `sessionStorage`: qualquer XSS lê esses valores `[OWASP]`. Um cookie `HttpOnly` fica invisível ao JavaScript `[MDN]`.

::: compare
::: bad
**Token legível por qualquer script**

```ts
localStorage.setItem('token', jwt);
```
:::
::: good
**Cookie que o JavaScript não lê**

```http
Set-Cookie: __Host-sid=38afes7a8; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600
```
:::
:::

O que cada atributo faz `[MDN]` `[OWASP]`:

- `HttpOnly`: esconde o cookie do JS (o browser ainda o envia nas requisições).
- `Secure`: só trafega em HTTPS (`localhost` é exceção).
- `SameSite`: defina **explicitamente** `Strict` ou `Lax`; omitir deixa o comportamento a cargo do browser.
- Prefixo `__Host-`: exige `Secure`, `Path=/` e nenhum `Domain`.

Também `[OWASP]`: gere o ID de sessão com o mecanismo do framework (aleatório, sem significado), **regenere o ID após o login** e imponha os timeouts **no servidor**. Para as senhas e sessões no servidor, veja a seção 3.

## 2.4 CSRF

Em um ataque *Cross-Site Request Forgery*, outro site faz o browser do usuário enviar uma requisição autenticada pelos cookies. As defesas `[OWASP]`:

- Use a proteção nativa do framework ou um middleware mantido (o pacote `csurf` está arquivado).
- `SameSite` é **reforço**, não defesa única. `Lax` ainda envia cookies em `GET` de navegação, então `GET` nunca deve alterar estado.
- Cabeçalho `Sec-Fetch-Site` (Fetch Metadata) como sinal principal, com `Origin` como fallback.
- XSS derrota qualquer token CSRF: as duas defesas andam juntas.

Esboço do guarda por Fetch Metadata em Express (para estudo; prefira solução mantida em produção):

```ts
import type { RequestHandler } from 'express';

const seguros = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfGuard = (origensPermitidas: ReadonlySet<string>): RequestHandler =>
  (req, res, next) => {
    if (seguros.has(req.method)) return next();
    const site = req.get('sec-fetch-site');
    const origin = req.get('origin');
    const ok = site
      ? site === 'same-origin' || site === 'none'
      : origin === undefined || origensPermitidas.has(origin);
    if (ok) return next();
    res.status(403).json({ error: { code: 'CSRF_BLOCKED' } });
  };
```

## 2.5 CSP e headers de segurança

A **Content-Security-Policy** limita de onde scripts podem vir e bloqueia scripts inline não autorizados `[MDN]`. Listas de hosts são frágeis; a recomendação é **nonce** (novo a cada resposta) ou hash com `'strict-dynamic'` `[OWASP]` `[MDN]`.

Comece em **modo relatório** e só então aplique:

```ts
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import helmet from 'helmet';

app.use((_req, res, next) => {
  res.locals.nonce = randomBytes(16).toString('base64');
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: {
      reportOnly: true, // troque para false depois de revisar os relatórios
      directives: {
        'script-src': [(_req, res) => `'nonce-${(res as Response).locals.nonce}'`, "'strict-dynamic'"],
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'frame-ancestors': ["'none'"],
      },
    },
  })
);
```

::: warning
O nonce precisa ser imprevisível, **novo por resposta** e inserido só nos `<script>` que você controla. Reutilizar o nonce ou marcar todo script automaticamente anula a proteção `[MDN]` `[OWASP]`. `unsafe-eval` continua valendo mesmo com nonce `[MDN]`.
:::

Outros headers recomendados `[OWASP]`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restritiva, `Cross-Origin-Opener-Policy: same-origin`, HSTS e remoção de `X-Powered-By`. O Helmet cuida da maioria. Ative HSTS com `preload` só quando todo o site funcionar em HTTPS `[OWASP]`.

## 2.6 CORS não é proteção do servidor

CORS é um mecanismo **do browser**. O servidor recebe a requisição de qualquer forma, formulários cross-site não passam por preflight e clientes que não são browser ignoram CORS `[MDN]`. Use CORS para **relaxar** a política de mesma origem com cuidado, nunca como controle de acesso.

::: compare
::: bad
**Qualquer origem, com cookies**

```ts
app.use(cors({ origin: '*', credentials: true }));
// O browser rejeita '*' com credenciais, e a tentativa
// de "consertar" ecoando qualquer Origin libera o site de qualquer um.
```
:::
::: good
**Lista exata (como em examples/01-rest-api)**

```ts
const permitidas = new Set(['https://app.exemplo.com.br']);

app.use(
  cors({
    credentials: true,
    origin: (origin, cb) => cb(null, origin === undefined || permitidas.has(origin)),
  })
);
```
:::
:::

Com credenciais, `*` é proibido em `Allow-Origin`, `Allow-Headers` e `Allow-Methods`. Com várias origens, ecoe só a origem que bateu com a lista e envie `Vary: Origin` `[MDN]`. O pacote `cors` faz isso por você.

## 2.7 Variáveis de ambiente do bundler e scripts de terceiros

Trate como **público** tudo que vai para o bundle do front-end. Variáveis expostas ao cliente (por exemplo, as que o Vite e o Next.js repassam ao browser) não podem conter chaves secretas. Confira a documentação da sua ferramenta para saber quais prefixos são expostos.

Para scripts de terceiros, prefira nonce ou hash na CSP; o atributo `integrity` (SRI) permite ao browser verificar o hash de um script externo `[MDN]`. Sobre as dependências do front-end, valem as regras da seção 6.

# 3. API

## 3.1 Valide toda entrada

Valide tipo, tamanho, formato e faixa de **toda** entrada, por allowlist, com uma biblioteca `[OWASP]`. Limite o tamanho do corpo (413) e exija `Content-Type` (415) `[OWASP]`. O `examples/01-rest-api` faz isso com `express.json({ limit: '100kb' })` e Zod.

```ts
import { z } from 'zod';

const criarTodo = z.strictObject({
  title: z.string().trim().min(1).max(120),
});

app.post('/api/v1/todos', (req, res) => {
  const input = criarTodo.parse(req.body); // lança ZodError se inválido
  // ...
});
```

::: tip
`z.object` descarta campos desconhecidos; `z.strictObject` **rejeita** a requisição. Escolha conforme o contrato: rejeitar ajuda a descobrir clientes errados.
:::

## 3.2 Autorize cada acesso (BOLA e função)

O problema nº 1 da lista de APIs da OWASP é o **BOLA** (*Broken Object Level Authorization*): o usuário A acessa o objeto do usuário B só trocando o ID na URL `[OWASP]`. Estar autenticado não basta. Decida a permissão **em cada endpoint**, para cada objeto `[OWASP]`.

::: compare
::: bad
**Qualquer usuário logado lê qualquer pedido**

```ts
app.get('/api/v1/pedidos/:id', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM pedidos WHERE id = $1', [req.params.id]);
  res.json({ data: rows[0] });
});
```
:::
::: good
**O dono entra na própria consulta**

```ts
app.get('/api/v1/pedidos/:id', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, status, total FROM pedidos WHERE id = $1 AND usuario_id = $2',
    [req.params.id, req.user.id]
  );
  if (rows.length === 0) return res.status(404).json({ error: { code: 'NOT_FOUND' } });
  res.json({ data: rows[0] });
});
```
:::
:::

Para ações administrativas, cheque o **papel** por função (API5): `DELETE`, exportações e rotas de gestão não podem depender só de "estar logado". Responda **401** sem credencial válida e **403** sem permissão; para métodos não permitidos, **405** `[OWASP]`.

## 3.3 Mass assignment e excesso de dados

*Mass assignment* é gravar no banco tudo que o cliente mandou, inclusive `role: "admin"`. O excesso de dados é o contrário: devolver a linha inteira, com campos internos. Os dois são o API3 `[OWASP]`.

::: compare
::: bad
**Body direto no banco, linha inteira na resposta**

```ts
const { rows } = await pool.query(
  'UPDATE usuarios SET nome = $1, role = $2 WHERE id = $3 RETURNING *',
  [req.body.nome, req.body.role, req.user.id]
);
res.json(rows[0]); // devolve password_hash, role, ...
```
:::
::: good
**Schema com campos permitidos e resposta enxuta**

```ts
const { nome } = z.strictObject({ nome: z.string().trim().min(1).max(80) }).parse(req.body);
const { rows } = await pool.query(
  'UPDATE usuarios SET nome = $1 WHERE id = $2 RETURNING id, nome',
  [nome, req.user.id]
);
res.json({ data: rows[0] });
```
:::
:::

## 3.4 Limite tentativas (rate limit)

Aplique limite de taxa em **todo o fluxo de autenticação**: login, recuperação de senha e verificação `[OWASP]`. Responda **429** ao exceder `[OWASP]`. Atrás de um proxy, configure `trust proxy` com a topologia real, não `true`, e use um *store* compartilhado se houver mais de uma instância `[OWASP]`.

O repositório ainda não inclui um limitador; um exemplo com o pacote `express-rate-limit`:

```ts
import rateLimit from 'express-rate-limit';

app.set('trust proxy', 1); // 1 proxy confiável à frente (ajuste à sua infra)

app.use(
  '/api/v1/login',
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7' })
);
```

## 3.5 Erros genéricos e `uncaughtException`

Devolva mensagens genéricas, sem stack trace nem detalhes internos `[OWASP]`. Registre o detalhe no log, com um ID de requisição. É exatamente o que faz o `errorHandler` de `examples/01-rest-api/src/app.ts`.

Para erros que ninguém tratou: **registre e encerre o processo**; não tente continuar `[OWASP]`. O orquestrador (Docker, systemd) sobe outro processo limpo.

```ts
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaughtException');
  process.exit(1);
});
```

Em Express 5, erros em handlers `async` já são repassados ao tratador de erros. Em `EventEmitter`, sempre registre um listener de `error` `[OWASP]`.

## 3.6 Senhas

Nunca guarde senha em texto puro nem com hash rápido (`sha256`). Use um algoritmo feito para senhas `[OWASP]`:

- **Argon2id** como primeira escolha: no mínimo 19 MiB de memória, 2 iterações, paralelismo 1.
- **scrypt** como alternativa: N = 2^17, r = 8, p = 1. O Node tem `crypto.scrypt` nativo `[Node.js]`.
- bcrypt só em sistemas legados, com custo 10 ou mais, e com a senha limitada a 72 bytes.
- Um *salt* único por senha (as bibliotecas geram) e comparação com `crypto.timingSafeEqual` `[Node.js]`.

```ts
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  senha: string, salt: Buffer, tamanho: number,
  opcoes: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

const opcoes = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

export async function hashSenha(senha: string): Promise<string> {
  const salt = randomBytes(16);
  const chave = await scrypt(senha, salt, 64, opcoes);
  return `${salt.toString('hex')}:${chave.toString('hex')}`;
}

export async function confereSenha(senha: string, guardado: string): Promise<boolean> {
  const [salt, esperado] = guardado.split(':');
  if (!salt || !esperado) return false;
  const chave = await scrypt(senha, Buffer.from(salt, 'hex'), 64, opcoes);
  const alvo = Buffer.from(esperado, 'hex');
  return alvo.length === chave.length && timingSafeEqual(alvo, chave);
}
```

::: note
O `examples/04-auth/src/password.ts` já usa N = 2^17, r = 8, p = 1, exige 12 caracteres e grava os parâmetros dentro do hash. Assim, hashes antigos continuam válidos e `needsRehash()` indica quando refazer o hash no login. O `maxmem` é definido explicitamente, pois N = 2^17 com r = 8 usa cerca de 128 MiB.
:::

## 3.7 Sessão e JWT no servidor

- Sessão: ID aleatório, regenerado após o login, com timeouts ocioso e absoluto **impostos no servidor**; no logout, invalide no servidor e expire o cookie `[OWASP]`.
- JWT: exija assinatura; **fixe o algoritmo no servidor** (não confie no header do token); valide `iss`, `aud` e `exp` `[OWASP]`.

::: compare
::: bad
**Aceita o que o token disser**

```ts
const payload = jwt.verify(token, chavePublica);
```
:::
::: good
**Algoritmo, emissor e audiência fixos**

```ts
const payload = jwt.verify(token, chavePublica, {
  algorithms: ['RS256'],
  issuer: 'https://auth.exemplo.com.br',
  audience: 'minha-api',
});
```
:::
:::

## 3.8 Headers e cache nas respostas

Use o Helmet, remova `X-Powered-By` e envie `Cache-Control: no-store` em respostas sensíveis `[OWASP]`. O `no-store` precisa ser configurado manualmente: `no-cache` ainda permite armazenar `[OWASP]`.

```ts
import helmet from 'helmet';

app.disable('x-powered-by');
app.use(helmet());
app.use('/api/v1/conta', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
```

## 3.9 Proteja o runtime Node.js

- **Timeouts HTTP:** configure `headersTimeout`, `requestTimeout` e `keepAliveTimeout` no servidor e ponha um proxy reverso na frente `[Node.js]`.
- **Prototype pollution:** valide a entrada com schema, evite *merge* recursivo de objetos do usuário, use `Map` ou `Object.create(null)` para dicionários e `Object.hasOwn()` `[OWASP]` `[Node.js]`.
- **Sem `eval()`** e sem `child_process.exec` com entrada do usuário; `node:vm` não é sandbox `[OWASP]`.
- **ReDoS:** evite expressões regulares com retrocesso catastrófico sobre entrada do usuário `[OWASP]`.
- **Inspector** (`--inspect`) nunca em produção `[Node.js]`.

O **Permission Model** do Node 24 (estável) restringe o que o processo pode tocar. A documentação o descreve como um **cinto de segurança** contra uso indevido por código confiável, **não** como sandbox contra código malicioso `[Node.js]`.

```bash
node --permission --allow-fs-read=/app --allow-fs-write=/tmp /app/dist/server.js
```

::: tip
O `--permission-audit` apenas reporta violações, sem bloquear: útil para descobrir quais permissões sua aplicação realmente usa antes de ligar o `--permission` `[Node.js]`.
:::

## 3.10 SSRF

*Server-Side Request Forgery* (API7) é quando sua API busca uma URL informada pelo usuário e acaba acessando serviços internos `[OWASP]`. Princípio geral: aceite só destinos de uma allowlist e bloqueie endereços internos e de metadados de nuvem. Antes de implementar um *fetcher* de URLs, leia a cheat sheet de prevenção de SSRF da OWASP (não detalhada neste guia).

# 4. Banco de dados

## 4.1 Consultas parametrizadas

A categoria **Injection** (A05) é a das consultas montadas por concatenação de texto `[OWASP]`. A defesa clássica é separar o SQL dos valores com parâmetros.

::: compare
::: bad
**Concatenação**

```ts
const { rows } = await pool.query(`SELECT id, nome FROM usuarios WHERE email = '${email}'`);
// email = "x' OR '1'='1"  retorna todos os usuários
```
:::
::: good
**Parâmetros do `pg`**

```ts
const { rows } = await pool.query('SELECT id, nome FROM usuarios WHERE email = $1', [email]);
```
:::
:::

Parâmetros valem para **valores**, não para nomes de tabela ou coluna. Para ordenação dinâmica, escolha o nome de coluna a partir de uma lista fixa do seu código.

## 4.2 Menor privilégio e isolamento por linha

A aplicação não deve conectar como superusuário. Crie um papel só com o necessário e, em sistemas multi-tenant, use **Row Level Security** (RLS) do PostgreSQL para que o próprio banco filtre por tenant, mesmo se uma consulta esquecer o filtro. Esta é a abordagem do `examples/02-postgres/migrations/001_tenant_rls.sql`:

```sql
CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT SELECT, INSERT ON projects TO app_user;

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_members_read_projects ON projects
  FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true));
```

::: tip
A RLS é uma camada extra, não substitui a checagem de dono na API (seção 3.2). As duas juntas são defesa em profundidade.
:::

## 4.3 O banco não é público

Não publique a porta do banco na internet. No `docker-compose.yml` do repositório, Postgres e Redis são publicados só em `127.0.0.1` e a senha vem de variável obrigatória (`${POSTGRES_PASSWORD:?...}`). Em produção, o banco deve ficar em rede privada, acessível apenas pela API.

# 5. Docker e containers

## 5.1 Dockerfile seguro

O Dockerfile ingênuo concentra os erros mais comuns: tag móvel, root, segredo na imagem e tudo num estágio só.

::: compare
::: bad
**Ingênuo**

```dockerfile
FROM node:latest
WORKDIR /app
COPY . .
ENV NPM_TOKEN=npm_xxxxxxxx
RUN npm install
CMD ["npm", "start"]
```
:::
::: good
**Multi-stage, versão fixa, não-root**

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-alpine@sha256:<digest> AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:24-alpine@sha256:<digest>
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build --chown=node:node /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
```
:::
:::

O que cada escolha resolve:

- **Tag específica, idealmente com digest** `sha256`, e nunca `latest` `[OWASP]` `[Docker]`. O digest garante reprodutibilidade, mas desliga as atualizações automáticas: use o Dependabot (`package-ecosystem: "docker"`) ou o Docker Scout para renovar `[Docker]`.
- **Multi-stage:** compila no estágio de build e copia só os artefatos; produção instala só dependências de produção `[OWASP]` `[Docker]`.
- **`USER node`** e `COPY --chown`, pois `USER` sozinho não muda o dono dos arquivos `[OWASP]`.
- **Sem segredo em `ENV`/`ARG`:** eles ficam no histórico e nas camadas. Para segredos no build, use BuildKit `RUN --mount=type=secret` `[OWASP]`.
- **`CMD` em exec form** e sem `npm start` como PID 1, para que o Node receba `SIGTERM` e faça um desligamento gracioso `[OWASP]`.

::: note
O `examples/01-rest-api/Dockerfile` do repositório já usa multi-stage, `npm ci --ignore-scripts`, `--omit=dev`, `USER node` e `CMD` em exec form. Ele fixa a tag (`node:24.23.0-alpine`), mas ainda **não fixa o digest**.
:::

## 5.2 `.dockerignore`

Evite que `.git`, `.env`, `node_modules` e logs entrem no contexto de build `[OWASP]` `[Docker]`. Um `.env` copiado por engano fica gravado numa camada da imagem. O repositório ignora `.env` e `.env.*` (exceto `.env.example`).

## 5.3 Compose endurecido

Estas opções cobrem as regras da cheat sheet de segurança do Docker `[OWASP]`:

```yaml
services:
  api:
    image: minha-api@sha256:<digest>
    init: true
    user: "node"
    read_only: true          # rootfs somente leitura
    tmpfs:
      - /tmp                 # escrita só onde precisa
    cap_drop:
      - ALL                  # sem capabilities extras
    security_opt:
      - no-new-privileges:true
    mem_limit: 256m
    pids_limit: 100
    ports:
      - "127.0.0.1:3000:3000"
    secrets:
      - db_password
secrets:
  db_password:
    file: ./db_password.txt
```

Linha a linha `[OWASP]`:

- `read_only` + `tmpfs`: o sistema de arquivos fica imutável; só `/tmp` aceita escrita.
- `cap_drop: [ALL]`: remove todas as *capabilities* do Linux; adicione só as necessárias e **nunca** use `--privileged`.
- `no-new-privileges`: impede que processos ganhem mais privilégios.
- Limites de memória, CPU e processos reduzem o estrago de um container fora de controle.
- **Portas em `127.0.0.1`:** o Docker pode contornar o UFW ao publicar portas; publicar no loopback evita expor o serviço sem querer. Para tráfego entre containers, prefira redes customizadas.
- `init: true` roda um processo `init` mínimo como PID 1 (aqui, conselho geral meu, alinhado à recomendação de usar um init `[OWASP]`).

**Healthcheck** (conselho geral meu): ajuda o orquestrador a saber se a API responde. O repositório usa `healthcheck` em Postgres e Redis, com `depends_on: condition: service_healthy`.

## 5.4 Segredos em runtime

Segredos montados como arquivo em `/run/secrets/<nome>` são mais seguros que variáveis de ambiente: reduzem o vazamento por logs e listagem de processos `[Docker]` `[OWASP]`. No Compose, o serviço só enxerga os segredos que listar `[Docker]`. Bancos como o Postgres aceitam o sufixo `_FILE` nas variáveis (`POSTGRES_PASSWORD_FILE`), mas essa é uma convenção da imagem, não do Compose `[Docker]`.

## 5.5 O que nunca fazer

::: security
- **Nunca monte `/var/run/docker.sock`** em um container, nem em modo somente leitura: quem controla o socket controla o host `[OWASP]`.
- **Nunca exponha o daemon Docker por TCP sem TLS** `[OWASP]`.
- **Nunca use `--privileged`** `[OWASP]`.
- Mantenha host, kernel e Docker Engine atualizados e **reconstrua as imagens** regularmente `[OWASP]`.
:::

Também `[OWASP]`: faça *lint* do Dockerfile e *scan* da imagem no CI (vulnerabilidades, segredos e más configurações), e considere SBOM, assinatura e registry confiável para a cadeia de suprimentos de imagens.

# 6. Supply chain e CI

A categoria **Software Supply Chain Failures** (A03) lembra que você roda código de centenas de pessoas que nunca viu `[OWASP]`.

## 6.1 Dependências

- **Lockfile commitado e `npm ci`**: falha se `package.json` e lockfile divergem `[npm]` `[OWASP]`.
- **`ignore-scripts=true` no `.npmrc`**: impede que pacotes executem *scripts* de instalação. Scripts diretos como `npm start` e `npm test` continuam rodando `[npm]`.
- **Versões exatas** (`save-exact=true`) para não receber versões novas sem revisar `[Node.js]` `[npm]`.
- **`npm audit`** no desenvolvimento e no CI; `--audit-level` define a severidade que faz o comando falhar (não filtra o relatório) `[npm]`. Lembre que ele envia a descrição das dependências ao registry `[npm]`.
- **`npm audit signatures`** verifica assinaturas do registry e *attestations* de proveniência `[npm]`.
- **Atrase versões novíssimas:** o npm tem a opção `min-release-age` (em dias) `[npm]`. Confira se sua versão do npm a suporta antes de contar com ela.
- **Typosquatting e *slopsquatting*** (nomes inventados por IA): antes de instalar, confira `npm view`, downloads, atividade e data `[OWASP]`.

O `.npmrc` do repositório:

```ini
engine-strict=true
audit=true
save-exact=true
ignore-scripts=true
```

::: compare
::: bad
**Instala o que estiver disponível**

```bash
npm install
```
:::
::: good
**Reprodutível, sem scripts e com auditoria**

```bash
npm ci --ignore-scripts
npm audit --audit-level=high --omit=dev
npm audit signatures
```
:::
:::

Ao **publicar** pacotes: ative 2FA, prefira *trusted publishing* por OIDC com *provenance*, e use `npm publish --dry-run` com a lista `files` para não publicar segredos por acidente `[OWASP]` `[Node.js]`.

## 6.2 GitHub Actions

As recomendações do GitHub `[GitHub]`:

- Fixe actions de terceiros por **SHA completo** de commit (verifique que vem do repositório original, não de um fork).
- O `GITHUB_TOKEN` deve ser somente leitura por padrão; amplie por job.
- Não interpole valores não confiáveis (título de PR, nome de branch) direto em `run:`; passe por variável de ambiente.
- Cuidado com `pull_request_target` e `workflow_run`: nunca faça checkout de código não confiável com privilégios.
- Use OIDC para acessar a nuvem, `CODEOWNERS` em `.github/workflows` e Dependabot para atualizar as actions.

::: compare
::: bad
**Tag móvel, token amplo, entrada interpolada**

```yaml
permissions: write-all
steps:
  - uses: actions/checkout@v4
  - run: echo "PR: ${{ github.event.pull_request.title }}"
```
:::
::: good
**SHA, permissão mínima, entrada via env**

```yaml
permissions:
  contents: read
steps:
  - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
  - run: echo "PR: $TITULO"
    env:
      TITULO: ${{ github.event.pull_request.title }}
```
:::
:::

## 6.3 Dependabot

Um arquivo `.github/dependabot.yml` mantém npm, actions e imagens Docker atualizados `[GitHub]` `[Docker]`:

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule: { interval: weekly }
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly }
  - package-ecosystem: docker
    directory: /examples/01-rest-api
    schedule: { interval: weekly }
```

# 7. Segredos

Segredo é qualquer coisa que dá acesso: senha de banco, chave de API, token, chave privada. As regras `[OWASP]`:

- **Fora do código e de arquivos de config em texto puro.** Use um gerenciador de segredos dedicado quando possível.
- **Menor privilégio:** cada serviço recebe só os segredos de que precisa, por ambiente.
- **Prefira arquivos montados em memória a variáveis de ambiente**, que vazam por listagem de processos, processos filhos, *crash dumps* e logs. Nunca `ENV`/`ARG` no Dockerfile.
- **Credenciais curtas e rotacionadas.** No CI, prefira OIDC a credenciais de longa duração.
- **Scanner de segredos** (por exemplo, `detect-secrets`) no *pre-commit* e no CI.
- **Nunca registre segredos em logs.**

::: security
**Se um segredo vazou, nesta ordem:** (1) **revogue** e **rotacione** a credencial; (2) procure uso suspeito; (3) só então limpe o código, os logs e o histórico do git, com cautela. Limpar o histórico sem revogar não adianta: quem copiou o segredo continua com ele `[OWASP]`.
:::

Valide a configuração na inicialização, como em `examples/01-rest-api/src/config.ts`: se uma variável obrigatória faltar, a aplicação deve falhar na hora, e não em produção, no meio de uma requisição.

```ts
import { z } from 'zod';

const env = z
  .object({
    DATABASE_URL: z.string().url(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  })
  .parse(process.env); // lança erro e impede o boot se algo faltar
```

# 8. Logs e monitoramento

A categoria **Security Logging and Alerting Failures** (A09) é sobre não conseguir enxergar um ataque enquanto ele acontece `[OWASP]`. Logue o que ajuda a investigar e **nunca** o que ajuda o atacante.

**O que registrar** `[OWASP]`: falhas de login, acessos negados, falhas de validação, erros de validação de token e eventos de segurança relevantes, antes e depois da ação, com ID de requisição.

**O que nunca registrar:** senhas, tokens, cookies, números de cartão e dados pessoais desnecessários `[OWASP]`. O pino tem **redação** de campos, como no `examples/01-rest-api/src/app.ts`:

```ts
import pino from 'pino';

const logger = pino({
  level: 'info',
  redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
});
```

Pontos de atenção:

- **Log estruturado em JSON** facilita busca e alerta. Como o JSON escapa quebras de linha, ele também dificulta a injeção de linhas falsas no log; ainda assim, nunca registre texto do usuário como se fosse mensagem confiável `[OWASP]`.
- **Redação por caminho só pega o que você listou.** Revise quando criar novos campos sensíveis.
- Em produção, **não exponha** stack trace ao cliente; registre no servidor `[OWASP]`.
- **Alertas:** de nada adianta registrar se ninguém olha. Defina alertas para picos de falhas de login, de 403 e de 5xx.
- Endpoints de gestão e métricas ficam fora da internet pública `[OWASP]`.

# 9. Como este repositório aplica isso

Mapa das regras para os arquivos do repositório *ready-for-production-nodejs*. A coluna "Lacuna" é franca sobre o que ainda não está lá.

### API, autenticação e banco

| Regra | Onde está | Lacuna |
|---|---|---|
| Helmet, `x-powered-by` desligado | `examples/01-rest-api/src/app.ts` | Sem CSP com nonce (é uma API JSON) |
| Validação com Zod e limite de body | `examples/01-rest-api/src/app.ts` | Sem checagem de dono (não há usuários nesse exemplo) |
| CORS com allowlist | `app.ts` e `config.ts` (`CORS_ORIGINS`) | Sem `Vary: Origin` explícito; o pacote `cors` cuida disso |
| Erros genéricos + log com ID | `errorHandler` em `app.ts` | Sem handler de `uncaughtException` |
| Redação de logs (pino) | `app.ts` (`authorization`, `cookie`) | Sem redação de campos de senha no corpo |
| Config validada no boot | `examples/01-rest-api/src/config.ts` | n/a |
| Hash de senha com scrypt e `timingSafeEqual` | `examples/04-auth/src/password.ts` | Ainda não há fluxo de login chamando `needsRehash()` |
| Cookie `HttpOnly`, `SameSite`, `Secure` | `examples/04-auth/src/session-cookie.ts` | `SameSite=Lax` sem prefixo `__Host-`; `Secure` só em produção |
| RLS por tenant, papel sem `BYPASSRLS` | `examples/02-postgres/migrations/001_tenant_rls.sql` | n/a |

### Docker, supply chain e CI

| Regra | Onde está | Lacuna |
|---|---|---|
| Dockerfile multi-stage, `USER node`, `--omit=dev` | `examples/01-rest-api/Dockerfile` | Tag fixa, mas sem digest `sha256` |
| `read_only`, `tmpfs`, `cap_drop`, `no-new-privileges` | `docker-compose.yml` (serviço `api`) | Sem `mem_limit` e `pids_limit` |
| Portas em `127.0.0.1` | `docker-compose.yml` | n/a |
| Senhas obrigatórias por variável | `docker-compose.yml` (`${POSTGRES_PASSWORD:?...}`) | Variáveis de ambiente, não Docker secrets |
| `.dockerignore` com `.env` | `.dockerignore` | n/a |
| `ignore-scripts`, `save-exact` | `.npmrc` | Sem `min-release-age` |
| Actions por SHA, `contents: read` | `.github/workflows/ci.yml` | Sem Dependabot nem `npm audit signatures` |
| `npm ci --ignore-scripts` e audit | `ci.yml`, script `audit:prod` | n/a |

::: tip
Use esta tabela como roteiro de evolução: cada lacuna é uma tarefa pequena, e a maioria cabe em um PR de poucas linhas.
:::

# Fontes

Páginas lidas em 2026-12-08. Os textos mudam com frequência: confira a versão atual antes de aplicar.

- `[OWASP]` OWASP Top 10:2025: https://top10.owasp.org/2025
- `[OWASP]` OWASP API Security Top 10 2023: https://api-security.owasp.org/editions/2023/en/0x11-t10
- `[OWASP]` Node.js Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html
- `[OWASP]` NodeJS Docker Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/NodeJS_Docker_Cheat_Sheet.html
- `[OWASP]` Docker Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html
- `[OWASP]` REST Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html
- `[OWASP]` Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- `[OWASP]` Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- `[OWASP]` Cross Site Scripting Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
- `[OWASP]` CSRF Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- `[OWASP]` Content Security Policy Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- `[OWASP]` HTTP Headers Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- `[OWASP]` Secrets Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- `[OWASP]` NPM Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html
- `[OWASP]` Prototype Pollution Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html
- `[Docker]` Building best practices: https://docs.docker.com/build/building/best-practices/
- `[Docker]` Docker Engine security: https://docs.docker.com/engine/security/
- `[Docker]` Compose: use secrets: https://docs.docker.com/compose/how-tos/use-secrets/
- `[Node.js]` Security Best Practices: https://nodejs.org/en/learn/getting-started/security-best-practices
- `[Node.js]` Permission Model (v24): https://nodejs.org/docs/latest-v24.x/api/permissions.html
- `[npm]` npm audit: https://docs.npmjs.com/cli/v11/commands/npm-audit
- `[npm]` npm config: https://docs.npmjs.com/cli/v11/using-npm/config
- `[MDN]` Set-Cookie: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- `[MDN]` Content Security Policy: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- `[MDN]` CORS: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
- `[GitHub]` Secure use reference: https://docs.github.com/en/actions/reference/security/secure-use

::: note
Todo o conteúdo foi parafraseado e reorganizado; os exemplos de código são meus. Itens que não encontrei nas páginas acima (healthcheck, detalhes de SSRF, parametrização de SQL em detalhe, variáveis do bundler, sintaxe de `mem_limit` e `pids_limit` do Compose) aparecem sem etiqueta, como conselho geral.
:::
