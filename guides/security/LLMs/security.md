Par humano: ../humans/security.md — mantenha ambos sincronizados.

# Segurança essencial para Node.js/TypeScript: regras detalhadas para agentes e LLMs

Versão: dezembro de 2026. Idioma: pt-BR. Escopo: front-end, API (Express 5), banco (PostgreSQL), Docker/Compose, supply chain e CI (npm, GitHub Actions), segredos, logs. Páginas lidas em 2026-12-08.

## Como ler este documento

- Cada regra tem ID estável (`SEC-<AREA>-<NN>`), a regra em uma frase, porquê, fonte (URL), aplicabilidade, como verificar e antipadrões.
- Etiquetas: `[OWASP]`, `[Docker]`, `[Node.js]`, `[npm]`, `[MDN]`, `[GitHub]` = a fonte documenta aquilo nas páginas lidas. `[Geral]` = conselho de engenharia deste guia, **não atribuível a fonte**; não cite como recomendação de fornecedor.
- Nenhuma regra substitui revisão de segurança humana. Ao gerar código, aplique as regras aplicáveis e declare as que não pôde aplicar.
- Itens da seção "Lacunas e itens não verificados" não devem ser afirmados como fato.
- Convenções do repositório de referência: Express 5, Helmet, Zod 4, pino, `pg` com consultas parametrizadas, Jest, workspaces npm.

## Regras rápidas (Quick rules)

```text
SEC-QUICK-01  Toda entrada é não confiável: valide por allowlist/schema (Zod), com limite de tamanho e Content-Type.
SEC-QUICK-02  Saída: deixe o framework escapar; textContent em vez de innerHTML; HTML de usuário só via DOMPurify.
SEC-QUICK-03  Sem token de sessão em localStorage/sessionStorage; cookie HttpOnly; Secure; SameSite explícito (preferir __Host-).
SEC-QUICK-04  CSP com nonce (novo por resposta) ou hash + strict-dynamic; object-src 'none'; base-uri restrito; começar em Report-Only.
SEC-QUICK-05  CORS: allowlist exata de origens; nunca * com credenciais; CORS não é controle de acesso.
SEC-QUICK-06  Autorize cada endpoint, cada objeto (BOLA) e cada função (papel); 401 sem credencial, 403 sem permissão.
SEC-QUICK-07  Mass assignment: schema com campos permitidos na entrada; campos explícitos na resposta (sem RETURNING * nem SELECT *).
SEC-QUICK-08  Rate limit em todo o fluxo de autenticação; 429; trust proxy com a topologia real (nunca true).
SEC-QUICK-09  Erros genéricos ao cliente, detalhe no log; uncaughtException: logar e encerrar.
SEC-QUICK-10  Senhas: Argon2id (19 MiB, t=2, p=1) ou scrypt (N=2^17, r=8, p=1); timingSafeEqual para comparar segredos.
SEC-QUICK-11  JWT: algoritmo fixado no servidor; validar iss, aud, exp; nunca em localStorage.
SEC-QUICK-12  SQL somente parametrizado ($1, $2); papel do banco sem superusuário; RLS para multi-tenant; porta do banco não pública.
SEC-QUICK-13  Dockerfile: base com tag específica (idealmente digest), multi-stage, USER node, COPY --chown, sem segredo em ENV/ARG, .dockerignore.
SEC-QUICK-14  Compose: read_only + tmpfs, cap_drop ALL, no-new-privileges, limites de recursos, portas em 127.0.0.1, secrets em arquivo.
SEC-QUICK-15  Nunca montar docker.sock, nunca expor o daemon sem TLS, nunca --privileged.
SEC-QUICK-16  npm: lockfile + npm ci --ignore-scripts, versões exatas, npm audit e npm audit signatures no CI, verificar nomes de pacotes novos.
SEC-QUICK-17  GitHub Actions: SHA completo, permissions: contents: read, sem interpolar entrada não confiável em run:.
SEC-QUICK-18  Segredos fora do código/imagem/logs; scanner no pre-commit e CI; vazou: revogar e rotacionar antes de limpar o histórico.
SEC-QUICK-19  Logs JSON com redação de authorization, cookie, senha, token; registrar eventos de segurança; alertar.
SEC-QUICK-20  Em produção não usar eval, child_process.exec com entrada de usuário, --inspect; Permission Model é cinto de segurança, não sandbox.
```

## Índice

1. Modelo mental
2. Front-end
3. API
4. Banco de dados
5. Docker e containers
6. Supply chain e CI
7. Segredos
8. Logs e monitoramento
9. Como o repositório de referência aplica as regras
10. Antipadrões consolidados
11. Fontes
12. Lacunas e itens não verificados

---

## 1. Modelo mental

**SEC-MODEL-01. Aplique defesa em profundidade: nenhuma camada é confiável sozinha.**
- Porquê: CSP, escape, cookie HttpOnly e container sem privilégios se complementam; XSS derrota tokens CSRF; SameSite é reforço, não defesa única.
- Fonte: `[OWASP]` XSS Prevention e CSRF Prevention cheat sheets (URLs na seção 11).
- Aplica-se: todo projeto.
- Verificar: para cada controle crítico, liste qual outro controle limita o dano se ele falhar.
- Antipadrão: "temos WAF/CSP, então não precisamos escapar".

**SEC-MODEL-02. Identifique fronteiras de confiança e valide/codifique tudo que as cruza.**
- Porquê: headers, cookies, query, body, nomes de arquivo e respostas de terceiros são entrada não confiável.
- Fonte: `[OWASP]` Node.js Security Cheat Sheet (validação por allowlist).
- Verificar: revisar cada handler: de onde vem cada valor usado em SQL, HTML, shell, URL de saída, caminho de arquivo.
- Antipadrão: validar só no front-end.

**SEC-MODEL-03. Use as listas OWASP como mapa, citando-as com cuidado.**
- Porquê: "OWASP Top 10:2025" é a edição que a página identifica como "2025 version"; a página **não declara explicitamente que é final**. Categorias vistas: A01 Broken Access Control, A02 Security Misconfiguration, A03 Software Supply Chain Failures, A04 Cryptographic Failures, A05 Injection, A06 Insecure Design, A07 Authentication Failures, A08 Software or Data Integrity Failures, A09 Security Logging and Alerting Failures, A10 Mishandling of Exceptional Conditions.
- API Security Top 10 2023 (mais recente listada): API1 BOLA, API2 Broken Authentication, API3 Broken Object Property Level Authorization, API4 Unrestricted Resource Consumption, API5 Broken Function Level Authorization, API6 Unrestricted Access to Sensitive Business Flows, API7 SSRF, API8 Security Misconfiguration, API9 Improper Inventory Management, API10 Unsafe Consumption of APIs.
- Fontes: https://top10.owasp.org/2025 e https://api-security.owasp.org/editions/2023/en/0x11-t10 `[OWASP]`.
- Antipadrão: afirmar que o Top 10:2025 é "final" ou comparar com 2021 sem verificar.

---

## 2. Front-end

**SEC-FE-01. Deixe o framework escapar a saída; use sinks seguros; vigie os escape hatches.**
- Porquê: XSS ocorre quando dado do usuário vira código; não há técnica única, use camadas e codificação conforme o contexto (corpo HTML, atributo entre aspas, JS, CSS, URL). Não coloque dados em `<script>`, comentários, `<style>`, handlers inline ou `eval`.
- Fonte: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
- Aplica-se: todo front-end e HTML gerado no servidor.
- Verificar: `grep -rnE "innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|bypassSecurityTrust|document\.write" src/`; cada ocorrência precisa de justificativa.
- Ruim: `el.innerHTML = \`Olá, ${nome}\``. Bom: `el.textContent = \`Olá, ${nome}\``. Também seguros: `insertAdjacentText`, `value`, `setAttribute` com nomes fixos.
- Antipadrão: sanitizar com regex própria; filtro/WAF no lugar de encoding contextual.

**SEC-FE-02. HTML vindo de usuário passa por sanitizador mantido (DOMPurify) e não é alterado depois.**
- Porquê: modificar a saída sanitizada pode reabrir vetores.
- Fonte: `[OWASP]` XSS Prevention (URL em SEC-FE-01).
- Aplica-se: editores de texto rico, comentários com formatação.
- Verificar: todo `dangerouslySetInnerHTML`/`innerHTML` recebe valor de `DOMPurify.sanitize(...)`; DOMPurify na versão atual (`npm outdated dompurify`).
- Exemplo: `<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />`.
- Antipadrão: sanitizar na entrada do banco e depois concatenar strings no render.

**SEC-FE-03. Use Trusted Types onde houver suporte.**
- Porquê: `require-trusted-types-for 'script'` obriga que sinks perigosos recebam valores sanitizados; é camada extra.
- Fonte: `[OWASP]` XSS Prevention.
- Aplica-se: apps com suporte dos browsers-alvo; introduzir primeiro em modo relatório.
- Verificar: header CSP contém `require-trusted-types-for 'script'`.

**SEC-FE-04. Não guarde token de sessão em localStorage/sessionStorage; use cookie HttpOnly; Secure; SameSite.**
- Porquê: qualquer XSS lê o storage; HttpOnly esconde o cookie do JS (a requisição ainda o envia).
- Fontes: `[OWASP]` Session Management https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html; `[MDN]` https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- Aplica-se: sessões e JWT de autenticação.
- Verificar: `grep -rnE "localStorage|sessionStorage" src/` não contém tokens; `curl -si <login> | grep -i set-cookie` mostra `HttpOnly; Secure; SameSite=...`.
- Bom: `Set-Cookie: __Host-sid=<id>; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600`.
- Antipadrão: `localStorage.setItem('token', jwt)`; cookie persistente longo; ID de sessão na URL.

**SEC-FE-05. Defina SameSite explicitamente e use o prefixo `__Host-` quando possível.**
- Porquê: omitir SameSite deixa o comportamento ao browser (alguns assumem Lax, com exceção de cerca de 2 minutos para POST cross-site). `__Host-` exige `Secure`, sem `Domain`, `Path=/`. Prefira Strict, ou Lax explícito. Evite `Domain` e cookies persistentes. Nome de cookie genérico.
- Fontes: `[MDN]` Set-Cookie; `[OWASP]` Session Management.
- Verificar: inspecionar o header Set-Cookie; teste automatizado (ver `examples/04-auth/src/session-cookie.test.ts`).
- Antipadrão: `Domain=.exemplo.com` sem necessidade; `SameSite=None` sem `Secure`.

**SEC-FE-06. Proteja requisições que mudam estado contra CSRF.**
- Porquê: o browser anexa cookies automaticamente. Use proteção nativa do framework ou middleware mantido (`csurf` está arquivado). App com estado: synchronizer token. Sem estado: double-submit **assinado** (HMAC ligado à sessão), nunca o ingênuo. Header customizado em AJAX força preflight. Fetch Metadata (`Sec-Fetch-Site`) é sinal principal, com fallback por `Origin`/`Referer` (comparação exata; `Origin: null` não é prova). Login também sofre CSRF.
- Fonte: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html e Node.js Security Cheat Sheet.
- Aplica-se: autenticação por cookie. APIs com token em header `Authorization` explícito têm menor exposição, mas confirme o modelo.
- Verificar: teste que envia `POST` com `Sec-Fetch-Site: cross-site` e espera 403; nenhum `GET` altera estado (`grep -rn "app.get" | revisar`).
- Antipadrão: confiar em SameSite sozinho (Lax ainda envia em GET de navegação); `GET` com efeito colateral; CAPTCHA como defesa de CSRF; ID de usuário como token.

**SEC-FE-07. Use CSP estrita com nonce (ou hash) e `'strict-dynamic'`, começando em Report-Only.**
- Porquê: CSP bloqueia scripts de hosts do atacante, inline, handlers inline, `javascript:` e `eval`. Allowlists de host são frágeis. Baseline: `script-src 'nonce-{RANDOM}'; object-src 'none'; base-uri 'none'` (+ `frame-ancestors 'none'`, `upgrade-insecure-requests` com HSTS). Exemplo OWASP: `script-src 'nonce-<random>' 'strict-dynamic'; object-src 'none'; base-uri 'self';`. `frame-ancestors` substitui X-Frame-Options. Relatórios via `Reporting-Endpoints`/`report-to` (`report-uri` está deprecated).
- Fontes: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html; `[MDN]` https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- Aplica-se: respostas HTML. Para APIs JSON, pelo menos `frame-ancestors 'none'`.
- Verificar: `curl -sI <url> | grep -i content-security-policy`; ferramenta de CSP evaluator; console do browser sem violações.
- Ruim: `script-src 'self' https://cdn.exemplo.com 'unsafe-inline'`. Bom: nonce novo por resposta, gerado com `crypto.randomBytes(16).toString('base64')` e inserido via template.
- Antipadrão: nonce reutilizado ou previsível; nonce em todo `<script>` marcado por middleware; CSP só no documento principal; `unsafe-eval` (continua valendo mesmo com nonce).

**SEC-FE-08. Sem JS inline, `eval` ou `javascript:` URLs.**
- Porquê: são o que a CSP estrita bloqueia; mova JS para arquivos e use `addEventListener`.
- Fontes: `[OWASP]` CSP Cheat Sheet; `[MDN]` CSP.
- Verificar: `grep -rnE "onclick=|javascript:|eval\(|new Function" src/ public/`.

**SEC-FE-09. Envie os headers de segurança do browser.**
- Porquê: valores recomendados: `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (preload só com HTTPS em todo o site), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), camera=(), microphone=()`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-site`, `X-Frame-Options: DENY` (preferir `frame-ancestors`), `Cache-Control: no-store` (sensível) ou `private`; `no-cache` ainda permite armazenar. Remova `X-Powered-By` e neutralize `Server`.
- Fonte: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- Aplica-se: Express: `helmet()` cobre a maior parte; `Permissions-Policy` e `no-store` podem exigir configuração manual (verificar na versão instalada do Helmet).
- Verificar: `curl -sI <url>` e comparar com a lista; teste de integração (ver `examples/01-rest-api/src/app.test.ts`).
- Antipadrão: HSTS com `preload` sem HTTPS completo.

**SEC-FE-10. CORS: allowlist exata de origens; nunca `*` com credenciais; CORS não protege o servidor.**
- Porquê: CORS é mecanismo do browser; o servidor ainda recebe a requisição; formulários cross-site não têm preflight (CSRF continua); clientes não-browser ignoram CORS. Credenciais exigem `Access-Control-Allow-Credentials: true` e proíbem `*` em Allow-Origin/Headers/Methods/Expose-Headers. Para várias origens: ecoe a origem que bateu com a lista e envie `Vary: Origin`. Preflight nunca leva credenciais. Desabilite CORS se não for necessário.
- Fontes: `[MDN]` https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS; `[OWASP]` REST Security Cheat Sheet.
- Verificar: `curl -si -H "Origin: https://evil.example" <url> | grep -i access-control` não deve ecoar a origem; teste com origem permitida e não permitida.
- Antipadrão: refletir qualquer `Origin`; regex frouxa (`.*exemplo.com`); tratar CORS como autenticação.

**SEC-FE-11. Trate variáveis do bundler expostas ao cliente como públicas.** `[Geral]`
- Porquê: tudo no bundle é legível por qualquer visitante. Cada ferramenta (Vite, Next.js) define quais prefixos são expostos; confira a documentação da ferramenta (não verificada neste guia).
- Verificar: `grep -rnE "VITE_|NEXT_PUBLIC_" .env* src/` e confirmar que nenhum valor é segredo; inspecionar o bundle gerado com `grep` por padrões de chave.
- Antipadrão: chave de API privada em variável exposta ao cliente.

**SEC-FE-12. Scripts de terceiros: nonce/hash na CSP e SRI.**
- Porquê: o atributo `integrity` permite ao browser verificar o hash de um script externo.
- Fonte: `[MDN]` CSP (cita `integrity` com hash para scripts externos).
- Verificar: `grep -rn "<script src=\"http" public/` e conferir `integrity` + `crossorigin`.
- Antipadrão: script de CDN sem versão nem integridade.

**SEC-FE-13. Dependências do front seguem as regras de supply chain (SEC-SC-*).**
- Verificar: ver SEC-SC-01 a SEC-SC-07.

---

## 3. API

**SEC-API-01. Valide toda entrada por allowlist/schema (tipo, tamanho, formato, faixa).**
- Porquê: entrada não validada é a raiz de injeção, DoS e mass assignment. Use tipos fortes, rejeite o inesperado, logue falhas de validação.
- Fontes: `[OWASP]` Node.js Security Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html; REST Security https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html
- Aplica-se: body, query, params, headers. Atenção a como o framework parseia query string em arrays/objetos.
- Verificar: toda rota chama `schema.parse(req.body)` (Zod); testes com tipos errados, strings gigantes, campos extras.
- Exemplo: `z.strictObject({ title: z.string().trim().min(1).max(120) }).parse(req.body)`.
- Antipadrão: usar `req.body` diretamente; validar só `typeof`.

**SEC-API-02. Limite o tamanho do corpo e exija Content-Type.**
- Porquê: 413 para corpo grande, 415 para tipo não esperado, 406 sem ecoar `Accept` em `Content-Type`. Limite global no proxy/ingress; por rota quando necessário; uploads com parser em streaming e limites explícitos.
- Fontes: `[OWASP]` Node.js e REST cheat sheets.
- Verificar: `curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: text/plain" -d x <url>` retorna 415; corpo de 200 KB retorna 413.
- Exemplo: `express.json({ limit: '100kb', type: 'application/json' })`.

**SEC-API-03. Exija autenticação e autorização em todo endpoint não público.**
- Porquê: a decisão de acesso é local a cada endpoint; autenticação centralizada em IdP. Status corretos: 401 sem credencial válida, 403 sem permissão. Permita só métodos listados (405 para o resto). Remova rotas desnecessárias; endpoints de gestão ficam fora da internet.
- Fonte: `[OWASP]` REST Security Cheat Sheet.
- Verificar: teste que chama cada rota sem credencial e espera 401; lista de rotas revisada (`app._router`/inventário).
- Antipadrão: confiar em "rota obscura"; middleware de auth aplicado só a parte das rotas.

**SEC-API-04. Previna BOLA: checar o dono do objeto em cada acesso.**
- Porquê: API1 da lista OWASP; trocar o ID na URL não pode dar acesso ao objeto de outro usuário.
- Fonte: `[OWASP]` https://api-security.owasp.org/editions/2023/en/0x11-t10
- Verificar: teste com dois usuários (A cria, B tenta ler/alterar/apagar e deve receber 404/403).
- Ruim: `SELECT * FROM pedidos WHERE id = $1`. Bom: `SELECT id, status, total FROM pedidos WHERE id = $1 AND usuario_id = $2`.
- Antipadrão: autorizar só na listagem e não no acesso por ID; IDs sequenciais sem checagem.

**SEC-API-05. Previna acesso por função indevida (BFLA).**
- Porquê: API5; ações administrativas exigem papel, checado por método/coleção/registro.
- Fonte: `[OWASP]` API Top 10 2023 e REST cheat sheet.
- Verificar: teste com usuário comum chamando rotas administrativas.

**SEC-API-06. Previna mass assignment e excesso de dados.**
- Porquê: API3; aceite só campos permitidos e devolva só os necessários. `z.object` descarta campos desconhecidos; `z.strictObject` os rejeita.
- Fontes: `[OWASP]` API Top 10 2023; Node.js cheat sheet ("retornar só os campos necessários").
- Verificar: teste enviando `role: "admin"` e conferindo que é rejeitado/ignorado; `grep -rnE "RETURNING \*|SELECT \*" src/`.
- Antipadrão: `UPDATE ... SET ...req.body`; `res.json(row)` com a linha inteira.

**SEC-API-07. Aplique rate limit em todo o fluxo de autenticação e em geral.**
- Porquê: login, reset, recuperação e verificação são alvos de força bruta. Responda 429. Configure `trust proxy` com a topologia real (não `true`); use store compartilhado entre instâncias.
- Fontes: `[OWASP]` Node.js e REST cheat sheets.
- Verificar: teste que faz N+1 tentativas e espera 429; `grep -rn "trust proxy"` com valor numérico/lista de sub-redes.
- Exemplo (pacote `express-rate-limit`, não presente no repositório de referência): `rateLimit({ windowMs: 15*60*1000, limit: 10, standardHeaders: 'draft-7' })`.
- Antipadrão: `app.set('trust proxy', true)` (permite forjar IP); limite em memória com várias instâncias.

**SEC-API-08. Erros genéricos ao cliente; detalhe no log; trate `uncaughtException`.**
- Porquê: stack trace vaza internals. Em `uncaughtException`: limpar, logar e sair; não retomar. Sempre registre listener `error` em `EventEmitter`. Express 5 repassa rejeições de handlers `async` ao tratador de erros.
- Fontes: `[OWASP]` Node.js e REST cheat sheets.
- Verificar: teste força erro 500 e confere corpo sem stack; `grep -rn "uncaughtException" src/`.
- Exemplo: `process.on('uncaughtException', (err) => { logger.fatal({ err }); process.exit(1); })`.
- Antipadrão: `res.status(500).send(err.stack)`; engolir exceções e seguir rodando.

**SEC-API-09. Use Helmet, remova `X-Powered-By`, envie `no-store` em respostas sensíveis.**
- Porquê: ver SEC-FE-09. Para APIs consumidas por browser: `Cache-Control: no-store`, `Content-Security-Policy: frame-ancestors 'none'`, `Content-Type` correto, HSTS, `nosniff`.
- Fontes: `[OWASP]` Node.js e REST cheat sheets; HTTP Headers cheat sheet.
- Verificar: `curl -sI` nas rotas sensíveis.
- Exemplo: `app.disable('x-powered-by'); app.use(helmet());` e `res.set('Cache-Control', 'no-store')`.

**SEC-API-10. Armazene senhas com Argon2id ou scrypt, com salt único.**
- Porquê: Argon2id é a primeira escolha (mínimo m=19456 KiB, t=2, p=1). Alternativa scrypt N=2^17, r=8, p=1. bcrypt só em legado, work factor >= 10, senha limitada a 72 bytes. PBKDF2-HMAC-SHA256 >= 600.000 iterações se exigir FIPS-140. Salt único por senha (bibliotecas geram). Pepper opcional, fora do banco, não substitui nada.
- Fontes: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html; `[Node.js]` cita `scrypt` e `timingSafeEqual` https://nodejs.org/en/learn/getting-started/security-best-practices
- Verificar: teste de round-trip; conferir parâmetros no código. Com `crypto.scrypt` e N=2^17, r=8, é preciso elevar `maxmem` (uso próximo de 128 MiB; o padrão do Node é menor).
- Exemplo: `scrypt(senha, salt, 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 })`.
- Nota: `examples/04-auth/src/password.ts` usa N=2^17, r=8, p=1 com `maxmem` explícito, grava os parâmetros no hash (`scrypt$N=…,r=…,p=…$salt$key`), aceita o formato legado e expõe `needsRehash()`; parâmetros armazenados têm teto (N ≤ 2^20, memória ≤ 512 MiB).
- Antipadrão: `sha256(senha)`, MD5, hash sem salt.

**SEC-API-11. Compare segredos em tempo constante.**
- Porquê: evita ataques de temporização.
- Fonte: `[Node.js]` Security Best Practices (`crypto.timingSafeEqual`).
- Verificar: `grep -rnE "===.*(token|secret|hash|signature)" src/`; garantir mesmo comprimento antes de `timingSafeEqual` (ele lança se diferirem).
- Antipadrão: `if (apiKey === process.env.API_KEY)`.

**SEC-API-12. Sessão no servidor: ID aleatório, regeneração, timeouts e logout.**
- Porquê: ID com >= 64 bits de entropia (ideal >= 128), CSPRNG, sem significado, mecanismo do framework; se armazenado no servidor, guarde o hash. Regenere o ID após login/mudança de privilégio e invalide o antigo. Timeouts no servidor: ocioso 2-5 min (alto valor) ou 15-30 min (baixo risco); absoluto 4-8 h. Logout: invalidar no servidor, expirar cookie, `Clear-Site-Data`, `Cache-Control: no-store`. Aceite o ID só em cookie.
- Fonte: `[OWASP]` Session Management Cheat Sheet.
- Verificar: teste que compara o ID antes e depois do login; teste de reuso do ID após logout.

**SEC-API-13. JWT: assinatura exigida, algoritmo fixado no servidor, claims validadas.**
- Porquê: rejeite tokens não assinados; prefira assinatura a MAC; o algoritmo vem do servidor, não do header; valide `iss`, `aud`, `exp` (e `nbf`); para logout, deny-list de `jti` até expirar; não guarde em localStorage.
- Fonte: `[OWASP]` REST Security Cheat Sheet.
- Verificar: teste com token `alg: none`, token expirado, `aud` errada.
- Ruim: `jwt.verify(token, chave)`. Bom: `jwt.verify(token, chavePublica, { algorithms: ['RS256'], issuer, audience })`.

**SEC-API-14. Configure timeouts HTTP e limites de conexão.**
- Porquê: mitigação de Slowloris e DoS: proxy reverso, `headersTimeout`, `requestTimeout`, `timeout`, `keepAliveTimeout`, `server.maxRequestsPerSocket`, `agent.maxSockets`; trate `error` em sockets. Não bloqueie o event loop.
- Fontes: `[Node.js]` Security Best Practices; `[OWASP]` Node.js cheat sheet.
- Verificar: `grep -rnE "headersTimeout|requestTimeout" src/`; teste de conexão lenta.

**SEC-API-15. Prevenção de prototype pollution.**
- Porquê: use `Map`/`Set`; `Object.create(null)` para dicionários; `Object.hasOwn()`; evite merge recursivo inseguro; valide entrada por schema (fonte Node.js). `Object.freeze()` em protótipos nativos é raso e exige teste de compatibilidade; `Object.seal()` não basta; `--disable-proto=delete` é defesa em profundidade (ainda possível via `constructor.prototype`).
- Fontes: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html; `[Node.js]` Security Best Practices.
- Verificar: `grep -rnE "lodash.merge|_\.merge|Object.assign\(.*req\." src/`; teste com payload `{"__proto__":{"x":1}}`.

**SEC-API-16. Evite `eval`, `child_process.exec` com entrada do usuário, `node:vm` como sandbox e regex com backtracking catastrófico.**
- Fonte: `[OWASP]` Node.js Security Cheat Sheet.
- Verificar: `grep -rnE "eval\(|new Function|child_process|execSync|exec\(" src/`; linters de segurança para ESLint; revisar regexes sobre entrada do usuário (ReDoS).
- Antipadrão: `exec(\`convert ${nome}\`)`; usar `execFile` com array de argumentos quando inevitável `[Geral]`.

**SEC-API-17. Nunca rode o inspector em produção; não use `insecureHTTPParser`.**
- Porquê: DNS rebinding (inspector) e request smuggling (parser inseguro).
- Fonte: `[Node.js]` Security Best Practices.
- Verificar: `grep -rnE "\-\-inspect|insecureHTTPParser" Dockerfile docker-compose.yml package.json`.

**SEC-API-18. Considere o Permission Model do Node 24 como cinto de segurança, não sandbox.**
- Porquê: Stability 2 (estável). `--permission` (impõe, `ERR_ACCESS_DENIED`) e `--permission-audit` (só reporta). Flags: `--allow-fs-read`, `--allow-fs-write`, `--allow-child-process`, `--allow-worker`, `--allow-addons`, `--allow-wasi`, `--allow-openssl-store`. O entrypoint é legível por padrão. Limitações: symlinks seguidos para fora dos paths, FDs já abertos, `--env-file` lido antes, workers com `execArgv` não herdam flags. Não protege contra código malicioso.
- Fonte: `[Node.js]` https://nodejs.org/docs/latest-v24.x/api/permissions.html
- Exemplo: `node --permission --allow-fs-read=/app --allow-fs-write=/tmp /app/dist/server.js`.
- Verificar: iniciar com `--permission-audit` em testes para mapear acessos; depois `--permission` e rodar a suíte.
- Não afirme: restrição de rede (a página da API v24 não lista flag de rede).

**SEC-API-19. SSRF: valide destinos de requisições de saída.** `[Geral]` + categoria `[OWASP]`
- Porquê: API7 (SSRF) é categoria da lista OWASP; a técnica detalhada (allowlist de hosts, bloqueio de IPs internos e de metadados de nuvem, resolução DNS segura) **não foi lida** na cheat sheet de SSRF e não deve ser citada como recomendação sourced.
- Verificar: toda chamada `fetch`/`axios` com URL derivada de entrada passa por allowlist; teste com `http://127.0.0.1`, `http://169.254.169.254`.
- Antipadrão: `fetch(req.body.url)`.

---

## 4. Banco de dados

**SEC-DB-01. Use consultas parametrizadas; nunca concatene valores em SQL.**
- Porquê: Injection é a categoria A05 `[OWASP]`; a técnica de parametrização é prática geral `[Geral]` (cheat sheet de SQL Injection não lida).
- Fonte da categoria: https://top10.owasp.org/2025
- Verificar: `grep -rnE "query\(\`|query\(.*\+" src/` não deve achar interpolação de entrada; teste com `' OR '1'='1`.
- Ruim: `` pool.query(`SELECT id FROM usuarios WHERE email = '${email}'`) ``. Bom: `pool.query('SELECT id FROM usuarios WHERE email = $1', [email])`.
- Nota: parâmetros valem para valores, não para identificadores; escolha nomes de coluna/tabela de uma lista fixa.

**SEC-DB-02. A aplicação conecta com papel de menor privilégio.** `[Geral]`
- Porquê: limita o dano de SQL injection e de bugs. Sem `SUPERUSER`, sem `BYPASSRLS`, `GRANT` só do necessário.
- Verificar: `\du` e `\dp` no psql; teste de migração (ver `examples/02-postgres/migrations/001_tenant_rls.test.ts`).
- Exemplo: `CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT SELECT, INSERT ON projects TO app_user;`.

**SEC-DB-03. Em multi-tenant, use Row Level Security como camada extra.** `[Geral]`
- Porquê: o banco filtra por tenant mesmo se uma consulta esquecer o filtro. `ENABLE` + `FORCE ROW LEVEL SECURITY`; políticas com `current_setting('app.tenant_id', true)`.
- Verificar: teste com dois tenants; a RLS não substitui SEC-API-04.

**SEC-DB-04. O banco não é público.** `[Geral]` alinhado a `[OWASP]` Docker (loopback e redes customizadas)
- Verificar: `docker compose config | grep -A2 ports` mostra `127.0.0.1:5432`; em produção, rede privada.
- Antipadrão: `ports: ["5432:5432"]` em host público.

**SEC-DB-05. Credenciais do banco vêm de segredos, não do código.**
- Verificar: ver SEC-SECRETS-*. `compose` com `${POSTGRES_PASSWORD:?mensagem}` falha se faltar.

---

## 5. Docker e containers

**SEC-CT-01. Use base oficial/mínima, com tag específica (idealmente digest), nunca `latest`.**
- Porquê: reprodutibilidade e superfície menor. Pin por digest `sha256` perde atualizações automáticas: use Dependabot (`package-ecosystem: "docker"`) ou `docker scout recommendations`. Prefira imagens de fonte confiável (Official, Verified Publisher, Docker-Sponsored OSS).
- Fontes: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/NodeJS_Docker_Cheat_Sheet.html; `[Docker]` https://docs.docker.com/build/building/best-practices/
- Verificar: `grep -nE "^FROM" Dockerfile` sem `:latest` e sem FROM sem tag; `hadolint Dockerfile` (ferramenta de lint, opcional).
- Ruim: `FROM node:latest`. Bom: `FROM node:24-alpine@sha256:<digest>`.
- Nota: o Dockerfile de referência fixa a tag (`node:24.23.0-alpine`) mas não o digest.

**SEC-CT-02. Rode como usuário não-root; use `COPY --chown`.**
- Porquê: `USER` não muda o dono dos arquivos copiados. Use UID/GID explícitos quando criar usuário próprio; sem `sudo`.
- Fontes: `[OWASP]` NodeJS Docker e Docker Security cheat sheets; `[Docker]` Best practices.
- Verificar: `docker run --rm <img> id` retorna `uid=1000(node)`; `grep -n USER Dockerfile`.
- Exemplo: `COPY --from=build --chown=node:node /app/dist ./dist` e `USER node`.

**SEC-CT-03. Use multi-stage e instale só dependências de produção.**
- Porquê: compila no estágio de build e copia só os artefatos; `npm ci --omit=dev`; `NODE_ENV=production`; imagem de produção separada da de build/teste.
- Fontes: `[OWASP]` NodeJS Docker; `[Docker]` Best practices.
- Verificar: `docker history <img>` sem toolchain de build; `docker run --rm <img> ls node_modules/.bin | head` sem devDependencies.

**SEC-CT-04. Sem segredos em `ARG`, `ENV` ou `COPY`; use BuildKit secrets no build.**
- Porquê: persistem no histórico e nas camadas da imagem.
- Fontes: `[OWASP]` NodeJS Docker e Secrets Management cheat sheets.
- Verificar: `grep -nE "^(ENV|ARG).*(TOKEN|KEY|PASSWORD|SECRET)" Dockerfile`; `docker history --no-trunc <img>`.
- Exemplo: `RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci --ignore-scripts` com `docker build --secret id=npmrc,src=$HOME/.npmrc .`.

**SEC-CT-05. Mantenha `.dockerignore` restritivo.**
- Porquê: evita `.git`, `node_modules`, `.env`, `.npmrc`, logs e credenciais no contexto/camadas.
- Fontes: `[OWASP]` NodeJS Docker; `[Docker]` Best practices.
- Verificar: `cat .dockerignore`; o repositório de referência ignora `.git`, `.env`, `.env.*` (exceto `.env.example`), `node_modules`, `dist`, `coverage`.

**SEC-CT-06. Inicie o Node com `CMD` em exec form, com init e desligamento gracioso.**
- Porquê: `npm start` como PID 1 não repassa sinais; trate `SIGINT`/`SIGTERM`. Use init (`dumb-init`, ou `init: true` no Compose, que é conselho geral `[Geral]` alinhado à recomendação).
- Fonte: `[OWASP]` NodeJS Docker cheat sheet.
- Verificar: `docker stop` encerra em poucos segundos sem SIGKILL (`docker inspect --format '{{.State.ExitCode}}'` diferente de 137).

**SEC-CT-07. Rootfs somente leitura com tmpfs para temporários.**
- Fonte: `[OWASP]` Docker Security Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html (regra #8).
- Exemplo (Compose): `read_only: true` + `tmpfs: [/tmp]`.
- Verificar: `docker compose config | grep -E "read_only|tmpfs"`; a app sobe e funciona sem escrever fora de `/tmp`.

**SEC-CT-08. Remova todas as capabilities e adicione só as necessárias; nunca `--privileged`.**
- Fonte: `[OWASP]` Docker Security (regra #3); `[Docker]` Engine security (capabilities em allowlist).
- Exemplo: `cap_drop: [ALL]`.
- Verificar: `docker compose config | grep -A1 cap_drop`; `grep -rn "privileged" docker-compose*.yml` vazio.

**SEC-CT-09. Ative `no-new-privileges`.**
- Fonte: `[OWASP]` Docker Security (regra #4).
- Exemplo: `security_opt: ["no-new-privileges:true"]`.

**SEC-CT-10. Limite memória, CPU, processos e reinícios.**
- Porquê: reduz o impacto de container fora de controle (regra #7). A sintaxe do Compose abaixo é do compose-spec, validada com `docker compose config -q` mas não lida na referência do Compose `[Geral]`.
- Exemplo: `mem_limit: 256m` e `pids_limit: 100`.
- Verificar: `docker stats --no-stream`; `docker inspect --format '{{.HostConfig.Memory}} {{.HostConfig.PidsLimit}}'`.

**SEC-CT-11. Publique portas em `127.0.0.1` e use redes customizadas.**
- Porquê: o Docker contorna o UFW ao publicar portas; loopback evita exposição acidental; redes customizadas limitam o tráfego entre containers.
- Fonte: `[OWASP]` Docker Security (regras #5 e #5a).
- Exemplo: `ports: ["127.0.0.1:3000:3000"]`.
- Verificar: `docker compose config | grep -A1 published`; `ss -ltnp` no host.
- Antipadrão: `ports: ["3000:3000"]` em servidor público sem firewall externo.

**SEC-CT-12. Segredos em runtime como arquivos (`/run/secrets`), não env vars.**
- Porquê: o Compose monta o segredo como arquivo; cada serviço só acessa os que listar; reduz vazamento por logs e processos. Somente containers Linux. `*_FILE` (ex.: `POSTGRES_PASSWORD_FILE`) é convenção de imagens específicas, não do Compose. Segredos de build são outro recurso (SEC-CT-04).
- Fontes: `[Docker]` https://docs.docker.com/compose/how-tos/use-secrets/; `[OWASP]` Docker Security (#12).
- Exemplo: `secrets: [db_password]` no serviço e `secrets: { db_password: { file: ./db_password.txt } }` no topo.
- Verificar: `docker compose config -q` com os arquivos de segredo presentes; app lê `/run/secrets/db_password`.

**SEC-CT-13. Nunca monte `/var/run/docker.sock`; nunca exponha o daemon sem TLS.**
- Porquê: o socket, mesmo read-only, permite alterar o host; a API do daemon usa socket Unix ou HTTPS com certificados.
- Fontes: `[OWASP]` Docker Security (#1); `[Docker]` Engine security https://docs.docker.com/engine/security/
- Verificar: `grep -rn "docker.sock" docker-compose*.yml .github/`; `ss -ltn | grep 2375`.

**SEC-CT-14. Faça lint de Dockerfile e scan de imagem no CI; considere SBOM e assinatura.**
- Fonte: `[OWASP]` Docker Security (#9, #13).
- Verificar: job de CI com scanner (por exemplo `docker scout cves`, Trivy ou Grype: escolha da equipe `[Geral]`) e falha acima de severidade definida.

**SEC-CT-15. Mantenha host, kernel e Docker Engine atualizados e reconstrua imagens.**
- Fonte: `[OWASP]` Docker Security (#0). Considere rootless/userns remap (#2, #11); `[Docker]` Engine security: userns não é ativo por padrão.

**SEC-CT-16. Healthcheck do serviço.** `[Geral]`
- Porquê: o orquestrador detecta quando a API não responde (a referência de HEALTHCHECK do Docker não foi lida).
- Exemplo (Compose): `healthcheck: { test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"], interval: 10s, timeout: 3s, retries: 3 }`.
- Verificar: `docker compose ps` mostra `healthy`.

Compose de referência (validado com `docker compose -f arquivo.yml config -q`):

```yaml
services:
  api:
    image: minha-api@sha256:<digest>
    init: true
    user: "node"
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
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

---

## 6. Supply chain e CI

**SEC-SC-01. Commite o lockfile e use `npm ci`.**
- Porquê: `npm ci` falha se `package.json` e lockfile divergem; instalações reprodutíveis.
- Fontes: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html; `[Node.js]` Security Best Practices.
- Verificar: `git ls-files package-lock.json`; CI e Dockerfile usam `npm ci`, não `npm install`.

**SEC-SC-02. `ignore-scripts=true` no `.npmrc`, liberando só o necessário.**
- Porquê: scripts de instalação de dependências são vetor de ataque. Default do npm é `false`; scripts diretos (`npm start`, `npm test`, `npm run`) continuam executando. Em monorepo, o `.npmrc` fica na raiz. Liberação pontual: `@lavamoat/allow-scripts`.
- Fontes: `[OWASP]` NPM Security; `[npm]` https://docs.npmjs.com/cli/v11/using-npm/config
- Verificar: `npm config get ignore-scripts` retorna `true`; build funciona com `npm ci --ignore-scripts`.

**SEC-SC-03. Fixe versões (`save-exact=true`).**
- Fonte: `[Node.js]` Security Best Practices; `[npm]` config (default `false`).
- Verificar: `grep -E "[\^~]" package.json` vazio nas dependências.

**SEC-SC-04. Rode `npm audit` no desenvolvimento e no CI.**
- Porquê: `npm audit` envia a descrição das dependências ao registry e exige lockfile; `--audit-level` define a severidade que faz o exit code ser diferente de 0 (não filtra o relatório); `--omit=dev` exclui dev; `npm audit fix --force` permite major (cautela).
- Fontes: `[npm]` https://docs.npmjs.com/cli/v11/commands/npm-audit; `[OWASP]` NPM Security.
- Verificar: `npm audit --audit-level=high --omit=dev` retorna 0 no CI (o repositório de referência usa `npm run audit:prod`).

**SEC-SC-05. Verifique assinaturas e proveniência: `npm audit signatures`.**
- Fonte: `[npm]` npm audit; mantenha o npm CLI atualizado.
- Verificar: `npm audit signatures` no CI (o repositório de referência ainda não o inclui).

**SEC-SC-06. Atrase a adoção de versões novíssimas.**
- Porquê: o npm tem `min-release-age` (dias; default `null`; erro se não houver versão elegível; existe `min-release-age-exclude`). A página de segurança do Node.js, em resumo lido, cita `min-release-age=1` a partir do npm 11.10.0; **a versão exata não foi confirmada pela página de config do npm**.
- Fontes: `[npm]` config; `[Node.js]` Security Best Practices; `[OWASP]` NPM Security ("atrasar adoção").
- Verificar: `npm config get min-release-age` e `npm --version` antes de depender disso.

**SEC-SC-07. Verifique nomes de pacotes antes de instalar (typosquatting, slopsquatting, dependency confusion).**
- Porquê: nomes sugeridos por IA podem não existir ou ser maliciosos. Confira `npm view <pkg>`, downloads, atividade, data e repositório. Dependency confusion: escopos + registry privado no `.npmrc`.
- Fonte: `[OWASP]` NPM Security Cheat Sheet.
- Verificar: revisão de `package.json` em cada PR; nenhum pacote novo sem justificativa.

**SEC-SC-08. Publicação de pacotes: 2FA, trusted publishing e `files`.**
- Porquê: `npm profile enable-2fa auth-and-writes`; trusted publishing via OIDC + provenance; tokens granulares, read-only e curtos; `npm publish --dry-run` e lista `files` evitam publicar segredos.
- Fontes: `[OWASP]` NPM Security; `[Node.js]` Security Best Practices.

**SEC-SC-09. GitHub Actions: fixe por SHA completo e use permissões mínimas.**
- Porquê: `GITHUB_TOKEN` é somente leitura por padrão; amplie por job. Verifique que o SHA vem do repositório original, não de fork.
- Fonte: `[GitHub]` https://docs.github.com/en/actions/reference/security/secure-use
- Verificar: `grep -rnE "uses: .*@[^0-9a-f]" .github/workflows` não deve achar tags móveis; `grep -n permissions .github/workflows/*.yml`.
- Ruim: `permissions: write-all` e `uses: actions/checkout@v4`. Bom: `permissions: { contents: read }` e `uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2`.

**SEC-SC-10. Evite injeção de script em workflows.**
- Porquê: valores não confiáveis (título de PR, nome de branch) não devem ser interpolados em `run:`; passe por variável de ambiente.
- Fonte: `[GitHub]` Secure use reference.
- Ruim: `run: echo "${{ github.event.pull_request.title }}"`. Bom: `env: { TITULO: "${{ github.event.pull_request.title }}" }` e `run: echo "$TITULO"`.

**SEC-SC-11. Cuidado com `pull_request_target` e `workflow_run`; use OIDC, environments, CODEOWNERS e Dependabot.**
- Porquê: nunca faça checkout de código não confiável com privilégios; OIDC evita credenciais de longa duração; `CODEOWNERS` em `.github/workflows`; Dependabot para actions.
- Fonte: `[GitHub]` Secure use reference; `[OWASP]` Secrets Management.
- Verificar: `grep -rn "pull_request_target" .github/workflows`.

---

## 7. Segredos

**SEC-SECRETS-01. Segredos fora do código e de configuração em texto puro.**
- Porquê: use gerenciador dedicado, criptografia em repouso, metadados (dono, finalidade, rotação).
- Fonte: `[OWASP]` https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- Verificar: scanner (SEC-SECRETS-05); `git ls-files | grep -E "\.env$"` vazio (apenas `.env.example`).

**SEC-SECRETS-02. Menor privilégio por workload e por ambiente.**
- Fonte: `[OWASP]` Secrets Management.
- Verificar: cada serviço do Compose lista só os segredos de que precisa.

**SEC-SECRETS-03. Prefira arquivos em memória a variáveis de ambiente; nunca `ENV`/`ARG` no Dockerfile.**
- Porquê: env vars vazam por listagem de processos, processos filhos, crash dumps e logs.
- Fontes: `[OWASP]` Secrets Management; `[Docker]` Compose secrets.
- Nota: o `docker-compose.yml` de referência usa variáveis de ambiente (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`) com falha obrigatória se ausentes; migrar para secrets é evolução possível.

**SEC-SECRETS-04. Rotação e credenciais de curta duração; OIDC no CI.**
- Porquê: rotação automatizada, sobreposição durante a troca, rotação imediata em suspeita; verificar que forks não expõem segredos.
- Fonte: `[OWASP]` Secrets Management.

**SEC-SECRETS-05. Scanner de segredos no pre-commit e no CI.**
- Fonte: `[OWASP]` Secrets Management (exemplo: detect-secrets).
- Verificar: hook de pre-commit ativo; job de CI.

**SEC-SECRETS-06. Resposta a vazamento: revogue e rotacione primeiro.**
- Porquê: ordem: revogar, rotacionar, monitorar uso anômalo, limpar código/logs/histórico git (com cautela). Tenha procedimento documentado.
- Fonte: `[OWASP]` Secrets Management.
- Antipadrão: reescrever o histórico sem revogar; `git push --force` achando que resolveu.

**SEC-SECRETS-07. Valide a configuração no boot.** `[Geral]`
- Porquê: variável obrigatória ausente deve impedir a inicialização (ver `examples/01-rest-api/src/config.ts`, Zod).
- Verificar: teste que chama `loadConfig` sem variável obrigatória e espera erro.

**SEC-SECRETS-08. Nunca registre segredos em logs.**
- Fonte: `[OWASP]` Secrets Management; ver SEC-LOG-02.

---

## 8. Logs e monitoramento

**SEC-LOG-01. Registre eventos de segurança em log estruturado.**
- Porquê: falhas de login, acessos negados, falhas de validação, erros de validação de token, com audit log antes/depois dos eventos de segurança e ID de requisição. A categoria A09 trata da falta disso.
- Fontes: `[OWASP]` Node.js e REST cheat sheets; https://top10.owasp.org/2025
- Verificar: teste que provoca 401/403/400 e confere uma linha de log por evento com `requestId`.

**SEC-LOG-02. Redija segredos e PII antes de logar.**
- Porquê: tokens, cookies, senhas e dados pessoais não pertencem aos logs.
- Fontes: `[OWASP]` Node.js, Secrets Management.
- Exemplo (pino): `redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token']`.
- Verificar: teste que loga uma requisição com `Authorization` e confere `[Redacted]` na saída.
- Antipadrão: `logger.info(req)` sem `redact`; `console.log(req.body)` em rotas de login.

**SEC-LOG-03. Neutralize quebras de linha (log injection).**
- Porquê: a OWASP pede neutralização; JSON estruturado (pino) escapa `\n` por construção `[Geral]`; evite mensagens de texto livre com entrada do usuário.
- Fontes: `[OWASP]` Node.js e REST cheat sheets.
- Verificar: teste com entrada contendo `\n` e conferir que sai como string JSON escapada.

**SEC-LOG-04. Não exponha stack trace nem detalhes ao cliente.**
- Fonte: `[OWASP]` REST e Node.js cheat sheets (ver SEC-API-08).

**SEC-LOG-05. Mantenha endpoints de gestão e métricas fora da internet.**
- Fonte: `[OWASP]` REST Security Cheat Sheet.
- Verificar: a configuração de rede/proxy não roteia `/metrics`, `/admin` externamente.

**SEC-LOG-06. Defina alertas.** `[Geral]`
- Porquê: registrar sem observar não detecta ataques (A09 inclui "alerting"). Alertas para picos de 401/403/429/5xx e falhas de login.
- Verificar: existe regra de alerta documentada para os eventos de SEC-LOG-01.

---

## 9. Como o repositório de referência aplica as regras

Repositório: `ready-for-production-nodejs`. Estado verificado nos arquivos citados.

| Regra | Arquivo | Estado |
|---|---|---|
| SEC-API-01, SEC-API-02 | `examples/01-rest-api/src/app.ts` | Zod + `express.json({ limit: '100kb', type: 'application/json' })` |
| SEC-API-09, SEC-FE-09 | `examples/01-rest-api/src/app.ts` | `helmet()` e `x-powered-by` desligado; sem CSP com nonce |
| SEC-FE-10 | `app.ts`, `config.ts` | CORS com allowlist (`CORS_ORIGINS`), `credentials: true` |
| SEC-API-08, SEC-LOG-04 | `errorHandler` em `app.ts` | Erro genérico + log com `requestId`; sem handler de `uncaughtException` |
| SEC-LOG-02 | `app.ts` | pino `redact` de `authorization` e `cookie` |
| SEC-SECRETS-07 | `examples/01-rest-api/src/config.ts` | Zod no boot |
| SEC-API-10, SEC-API-11 | `examples/04-auth/src/password.ts` | scrypt N=2^17, r=8, p=1 + `timingSafeEqual` + `needsRehash()`; mínimo de 12 caracteres |
| SEC-FE-04, SEC-FE-05 | `examples/04-auth/src/session-cookie.ts` | `HttpOnly`, `SameSite=Lax`, `Secure` em produção; sem `__Host-` |
| SEC-DB-02, SEC-DB-03 | `examples/02-postgres/migrations/001_tenant_rls.sql` | papel `NOBYPASSRLS`, `FORCE ROW LEVEL SECURITY` |
| SEC-CT-01 a SEC-CT-03 | `examples/01-rest-api/Dockerfile` | multi-stage, tag exata sem digest, `--omit=dev`, `USER node`, exec form |
| SEC-CT-05 | `.dockerignore` | `.git`, `.env`, `.env.*`, `node_modules`, `dist`, `coverage` |
| SEC-CT-07 a SEC-CT-09, SEC-CT-11 | `docker-compose.yml` (api) | `read_only`, `tmpfs`, `cap_drop: ALL`, `no-new-privileges`, `127.0.0.1` |
| SEC-CT-10 | `docker-compose.yml` | ausente (`mem_limit`, `pids_limit`) |
| SEC-SECRETS-03 | `docker-compose.yml` | env vars obrigatórias (`${POSTGRES_PASSWORD:?...}`), sem Docker secrets |
| SEC-SC-02, SEC-SC-03 | `.npmrc` | `ignore-scripts=true`, `save-exact=true`, `audit=true`, `engine-strict=true` |
| SEC-SC-06 | `.npmrc` | ausente (`min-release-age`) |
| SEC-SC-01, SEC-SC-04 | `.github/workflows/ci.yml`, `package.json` | `npm ci --ignore-scripts`; `audit:prod` = `npm audit --omit=dev --audit-level=low` |
| SEC-SC-05 | `ci.yml` | ausente (`npm audit signatures`) |
| SEC-SC-09 | `ci.yml` | actions por SHA, `permissions: contents: read` |
| SEC-SC-11 | `.github/` | sem `dependabot.yml` nem `CODEOWNERS` |

## 10. Antipadrões consolidados

- `innerHTML` com dado do usuário; token em `localStorage`; CORS refletindo qualquer origem.
- `req.body` direto em SQL; `SELECT *`/`RETURNING *` na resposta; autorização só no login.
- `sha256(senha)`; `jwt.verify` sem `algorithms`; `trust proxy: true`.
- `FROM node:latest`; container como root; `ENV TOKEN=...`; `-v /var/run/docker.sock`; `--privileged`.
- `npm install` no CI; `uses: ...@v4` em actions de terceiros; `permissions: write-all`.
- Segredo no repositório "temporariamente"; limpar histórico sem rotacionar a credencial.
- Logar `req` inteiro; stack trace na resposta; capturar `uncaughtException` e continuar.

## 11. Fontes

Páginas lidas em 2026-12-08; confira a versão atual.

`[OWASP]`
- https://top10.owasp.org/2025
- https://api-security.owasp.org/editions/2023/en/0x11-t10
- https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/NodeJS_Docker_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html

`[Docker]`
- https://docs.docker.com/build/building/best-practices/
- https://docs.docker.com/engine/security/
- https://docs.docker.com/compose/how-tos/use-secrets/

`[Node.js]`
- https://nodejs.org/en/learn/getting-started/security-best-practices
- https://nodejs.org/docs/latest-v24.x/api/permissions.html

`[npm]`
- https://docs.npmjs.com/cli/v11/commands/npm-audit
- https://docs.npmjs.com/cli/v11/using-npm/config

`[MDN]`
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS

`[GitHub]`
- https://docs.github.com/en/actions/reference/security/secure-use

## 12. Lacunas e itens não verificados

Não afirme como fato sourced:

- Que o OWASP Top 10:2025 é a edição "final", ou comparações com a edição de 2021: a página não declara isso.
- Técnica detalhada de prevenção de SSRF (cheat sheet de SSRF não lida) e de SQL Injection (cheat sheet não lida); a parametrização é conselho geral.
- Regras específicas de variáveis expostas pelo bundler (Vite, Next.js): não verificadas.
- Sintaxe e semântica detalhadas de `read_only`, `cap_drop`, `security_opt`, `mem_limit`, `pids_limit`, `init` e `healthcheck` na referência do Compose: não lidas; o snippet foi validado só com `docker compose config -q`. A referência `HEALTHCHECK` do Docker também não foi lida.
- Versão do npm em que `min-release-age` surgiu (11.10.0 aparece só em resumo da página do Node.js; a página de config do npm não informa versão).
- Restrição de rede no Permission Model do Node 24: não consta na página da API v24.
- NIST SP 800-190 (guia de segurança de containers): não consultado.
- A página de boas práticas do Docker (build) não trouxe segredos nem HEALTHCHECK e não tem data.
- Os resumos das páginas foram lidos via ferramenta de leitura que parafraseia; trechos literais podem diferir. Valores numéricos (parâmetros de Argon2id/scrypt, timeouts de sessão) devem ser reconferidos na fonte antes de uso normativo.

---

Licença: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pt-br). Autor: Newton Lomar. Escrito como agradecimento aos doadores da Festa das Crianças (https://festadascriancas.org).
