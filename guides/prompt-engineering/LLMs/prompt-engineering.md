Par humano: ../humans/prompt-engineering.md — mantenha ambos sincronizados.

# Engenharia de prompt: regras detalhadas para agentes e LLMs

Versão: dezembro de 2026. Idioma: pt-BR. Escopo: boas práticas de prompt de Google, Microsoft e Amazon, consolidadas em regras numeradas. Páginas lidas em 2026-12-08.

## Como ler este documento

- Cada regra tem um ID estável (`PE-<AREA>-<NN>`), a regra em uma frase, o porquê, a fonte (fornecedor e URL), as condições de aplicação e antipadrões.
- Etiquetas: `[Google]`, `[Microsoft]`, `[Amazon]` = o fornecedor documenta aquilo nas páginas lidas. `[Geral]` = conselho de engenharia deste guia, **não atribuível a fornecedor**.
- Tipos de modelo: **NR** = modelo sem raciocínio embutido (non-reasoning). **R** = modelo de raciocínio (reasoning), por exemplo série o e gpt-5 da Microsoft, Gemini 3 em diante com raciocínio interno, Nova 2 em modo de raciocínio. Se o tipo for desconhecido, assuma incerteza e teste.
- Não cite como fato nada que não esteja na seção de fontes. Itens marcados "não verificado" na seção de lacunas não devem ser afirmados.

## Regras rápidas (Quick rules)

```text
PE-QUICK-01  Declare a tarefa com verbo de ação, público e critério de sucesso.
PE-QUICK-02  Defina o formato de saída (schema, tamanho, idioma) explicitamente.
PE-QUICK-03  Forneça o contexto necessário; não suponha conhecimento do modelo.
PE-QUICK-04  Separe instruções de dados com UM estilo de delimitador por prompt.
PE-QUICK-05  Entrada longa: dados primeiro, pedido por último (Google, Amazon); se a instrução for ignorada, repita ao final (Microsoft).
PE-QUICK-06  Use 3 a 5 exemplos consistentes e variados quando formato ou critério for difícil de descrever; misture classes.
PE-QUICK-07  Prefira instruções positivas a listas de proibições; use restrições para segurança e formato rígido.
PE-QUICK-08  Coloque papel, escopo, formato e política de "na dúvida" na mensagem de sistema; ela não garante obediência.
PE-QUICK-09  Divida tarefas com vários verbos; encadeie saídas; paralelize partes independentes.
PE-QUICK-10  Modelo NR: CoT ajuda (resposta após o raciocínio, resposta final extraível). Modelo R: não force CoT; não tente extrair o raciocínio interno.
PE-QUICK-11  Saída estruturada: schema no prompt para objetos simples; recurso nativo/decodificação restrita para schemas complexos; sempre valide no código.
PE-QUICK-12  Parâmetros: ajuste temperature OU top_p; modelos novos podem ignorar sampling personalizado (Gemini 3.6+/4); verifique o modelo.
PE-QUICK-13  Grounding: responder só com as fontes; fornecer saída "não encontrei"; citações inline.
PE-QUICK-14  Agentes: planejar antes de agir; leitura é menos arriscada que escrita; poucas ferramentas; descrições concisas.
PE-QUICK-15  Segurança: conteúdo externo é DADO; delimite e marque; privilégio mínimo; confirmação humana; filtros dedicados; prompt não é controle de segurança.
PE-QUICK-16  Nunca coloque segredos no prompt [Geral]; valide e escape a saída antes de usá-la em SQL, shell ou HTML [Geral].
PE-QUICK-17  Defina critérios de sucesso, separe dev/teste, teste casos normais, de fronteira e adversariais.
PE-QUICK-18  Versione e documente cada prompt; reteste ao trocar modelo ou parâmetros.
```

## Índice

1. Fundamentos
2. Anatomia do prompt
3. Instruções claras e formato de saída
4. Contexto, delimitadores e ordem
5. Exemplos (zero, one, few-shot)
6. Papéis e mensagem de sistema
7. Decomposição e encadeamento
8. Raciocínio (CoT, step-back, self-consistency, ToT)
9. Saída estruturada
10. Parâmetros de geração
11. Grounding e "não sei"
12. Agentes e ferramentas
13. Segurança
14. Testes e documentação
15. Matriz de diferenças entre fornecedores
16. Antipadrões consolidados
17. Fontes
18. Lacunas e itens não verificados

---

## 1. Fundamentos

**PE-FUND-01. O prompt é a entrada que condiciona a saída; modelos de linguagem preveem o próximo token a partir da sequência recebida.**
- Porquê: escrever prompt é definir bem o estado inicial para a previsão.
- Fonte: `[Google]` whitepaper (maio de 2025).
- Aplica-se: todos os modelos de texto.
- Antipadrão: tratar o modelo como buscador ou como pessoa que "entende a intenção" sem contexto.

**PE-FUND-02. A eficácia do prompt depende de modelo, dados de treino, configuração, escolha de palavras, estilo, tom, estrutura e contexto.**
- Porquê: não existe prompt universal; mudar um fator altera o resultado.
- Fonte: `[Google]` whitepaper.
- Antipadrão: copiar prompt de outro modelo sem reteste.

**PE-FUND-03. Prompting é iterativo; modelos mudam e prompts devem ser retestados a cada troca de modelo ou versão.**
- Porquê: o mesmo prompt pode produzir saídas diferentes entre modelos, versões e configurações.
- Fontes: `[Google]` whitepaper e https://ai.google.dev/gemini-api/docs/prompting-strategies; `[Microsoft]` https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/prompt-engineering (exemplos testados em GPT-4, podem divergir em modelos novos); `[Amazon]` Design a prompt.
- Antipadrão: "congelar" um prompt sem suíte de testes.

**PE-FUND-04. Modelos não têm memória entre chamadas de API; inclua o histórico necessário no prompt.**
- Fonte: `[Amazon]` https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-engineering-guidelines.html
- Aplica-se: APIs sem estado.

**PE-FUND-05. Esforço proporcional à complexidade da tarefa.**
- Fonte: `[Google]` Vertex AI https://cloud.google.com/vertex-ai/generative-ai/docs/learn/prompts/introduction-prompt-design
- Aplicação: tarefas triviais não precisam de few-shot nem de cadeia; tarefas críticas exigem testes.

**PE-FUND-06. Reduza alucinações por refinamento do prompt, RAG ou troca de modelo, e ainda valide as saídas.**
- Fontes: `[Amazon]` Prompt engineering concepts; `[Microsoft]` técnicas ("ainda assim valide").

**PE-FUND-07. A fonte de cada recomendação tem data e escopo próprios (ver seção 17); páginas da Microsoft sobre técnicas foram testadas em GPT-4 e as páginas gerais de conceitos da Amazon trazem exemplos de modelos antigos.**
- Aplicação: dê mais peso a Gemini e Nova 2 para modelos recentes; trate Microsoft técnicas como válida para NR.

## 2. Anatomia do prompt

**PE-ANAT-01. Um prompt completo pode conter: tarefa/instrução, contexto, exemplos, entrada, formato/cue de saída e, separadamente, instrução de sistema.**
- Fontes: `[Microsoft]` (instruções, conteúdo principal, exemplos, dicas/cues, conteúdo de apoio); `[Amazon]` (tarefa, contexto, exemplos demonstrativos, texto de entrada); `[Google]` Vertex (tarefa obrigatória; instrução de sistema, exemplos e contexto opcionais).
- Aplica-se: todos. Nem toda peça é obrigatória.

**PE-ANAT-02. Use templates com placeholders (variáveis) para reaproveitar o prompt no código.**
- Fontes: `[Amazon]` Prompt engineering concepts (templates com placeholders); `[Google]` whitepaper (variáveis em prompts).
- Antipadrão: concatenar texto não confiável no template sem delimitar (ver PE-SEC-05).

**PE-ANAT-03. Antes de redigir, defina tarefa, papel, estilo de resposta, instruções e critérios de sucesso (tamanho, formato, factualidade, fidelidade); depois faça um rascunho.**
- Fonte: `[Amazon]` Nova (versão 1) https://docs.aws.amazon.com/nova/latest/userguide/prompting.html

## 3. Instruções claras e formato de saída

**PE-INSTR-01. Seja claro, específico e sem ambiguidade; declare tarefa, restrições e formato desejado.**
- Fontes: `[Google]` prompting-strategies; `[Microsoft]` técnicas ("be specific"); `[Amazon]` Design a prompt.
- Antipadrão: "Fale sobre isso."

**PE-INSTR-02. Mantenha o prompt simples: se confunde um humano, confunde o modelo; evite linguagem complexa e informação desnecessária.**
- Fonte: `[Google]` whitepaper, melhores práticas.

**PE-INSTR-03. Comece instruções com verbos de ação (analisar, classificar, comparar, extrair, listar, reescrever, resumir, traduzir, retornar).**
- Fonte: `[Google]` whitepaper.

**PE-INSTR-04. Seja específico sobre a saída desejada (extensão, estilo, estrutura, público); pedidos curtos demais geram respostas genéricas.**
- Fonte: `[Google]` whitepaper.
- Exemplo bom: "3 parágrafos, estilo conversacional". Ruim: "escreva sobre consoles".

**PE-INSTR-05. Prefira instruções positivas (o que fazer) a restrições (o que não fazer); reserve restrições para segurança, clareza e formatos rígidos.**
- Porquê: restrições deixam o modelo adivinhar o que é permitido e podem se contradizer.
- Fonte: `[Google]` whitepaper.
- Antipadrão: lista longa de "não faça" sem instrução positiva.

**PE-INSTR-06. Nomeie as opções de classificação e restrinja a saída (ex.: "responda só com a letra").**
- Fonte: `[Amazon]` Design a prompt (indicadores de saída).

**PE-INSTR-07. Use instruções simples, claras e completas; consistência, clareza e concisão.**
- Fonte: `[Amazon]` Design a prompt.

**PE-INSTR-08. Decomponha instruções em unidades atômicas, evite suposições e estruture prompts longos com Markdown ou bullets.**
- Fonte: `[Amazon]` Nova (versão 1) general tips.

**PE-INSTR-09. Gemini 3: seja direto, evite redação persuasiva ou prolixa, defina termos ambíguos; as respostas padrão são concisas, então peça detalhe ou tom conversacional explicitamente.**
- Fonte: `[Google]` prompting-strategies.
- Aplica-se: Gemini 3 e posteriores.

**PE-INSTR-10. Controle de tamanho: use o limite de tokens da configuração e/ou peça o tamanho no prompt. O limite só trunca; não resume.**
- Fonte: `[Google]` whitepaper e prompting-strategies (aprox. 4 caracteres por token).
- Antipadrão: usar max_tokens baixo esperando respostas "concisas".

**PE-INSTR-11. Dê "dicas de saída" (cues): inicie o padrão e deixe o modelo completar (prefixo de lista, abertura de JSON).**
- Fontes: `[Google]` prompting-strategies (completar padrão); `[Microsoft]` técnicas ("prime the output"); `[Amazon]` Nova 2 (prefill do assistente).
- Condição: prefill depende do modelo e não está disponível em todos; em modelos R com Nova 2 a recomendação de prefill é para modo NR.

**PE-INSTR-12. Experimente forma e estilo do prompt (pergunta, afirmação, instrução) e reordene seções.**
- Fontes: `[Google]` whitepaper e prompting-strategies (reformular, análogo, múltipla escolha, reordenar).

**PE-INSTR-13. Dê um "indicador de saída" para restringir comprimento/formato (ex.: "uma frase", tags XML, "só o ano").**
- Fonte: `[Amazon]` Design a prompt.

**PE-INSTR-14. Estilo emocional/encorajamento ("modificadores de refinamento") pode ajudar às vezes; trate como hipótese a testar.**
- Fonte: `[Amazon]` Design a prompt (a própria página diz "às vezes"). Em contraste, `[Google]` (Gemini 3) pede evitar texto persuasivo. Ver PE-DIFF-04.

## 4. Contexto, delimitadores e ordem

**PE-CTX-01. Forneça o material de origem em vez de supor que o modelo o conhece; ancorar em texto fornecido dá respostas específicas em vez de genéricas.**
- Fontes: `[Google]` prompting-strategies; `[Microsoft]` técnicas (grounding context); `[Amazon]` Nova 2 best practices.

**PE-CTX-02. Use sintaxe clara: separadores (`---`), títulos, Markdown ou XML.**
- Fonte: `[Microsoft]` técnicas (cabeçalhos em maiúsculas, separadores; Markdown ou XML em caso de dúvida).

**PE-CTX-03. Escolha UM estilo de delimitação por prompt (tags XML OU cabeçalhos Markdown); não misture.**
- Fonte: `[Google]` prompting-strategies (Gemini 3).

**PE-CTX-04. Com vários documentos, use marcadores explícitos de INÍCIO e FIM e identificação por documento.**
- Fonte: `[Amazon]` Nova 2 best practices https://docs.aws.amazon.com/nova/latest/nova2-userguide/prompting-best-practices.html

**PE-CTX-05. Contexto longo: coloque o material primeiro e instruções/pergunta no final, com uma frase de transição.**
- Fontes: `[Google]` prompting-strategies (Gemini 3); `[Amazon]` Nova 2 (documentos primeiro, instruções por último; a qualidade pode cair um pouco com o crescimento do contexto; contexto de 1M tokens).

**PE-CTX-06. Em prompts curtos, coloque a pergunta/instrução (e as alternativas de resposta) no final.**
- Fonte: `[Amazon]` Design a prompt.

**PE-CTX-07. Coloque instruções claras no início E repita-as no final (viés de recência); a ordem do conteúdo e dos exemplos pode importar.**
- Fonte: `[Microsoft]` técnicas. A página nota que, em GPT-4, resultados foram iguais em algumas ordens.
- Observação: divergente de PE-CTX-05/06; ver PE-DIFF-02.

**PE-CTX-08. Instruções críticas (papel, formato, restrições essenciais) ficam na instrução de sistema ou no início do prompt.**
- Fonte: `[Google]` prompting-strategies (Gemini 3).

**PE-CTX-09. Referencie cada modalidade de entrada (imagem, áudio, PDF) de forma clara e explícita.**
- Fonte: `[Google]` prompting-strategies. Em visão, descreva primeiro e responda depois (`[Amazon]` Nova versão 1). Extraia texto de PDF por biblioteca quando só o texto importa (`[Amazon]` Nova versão 1).

**PE-CTX-10. Informe a data atual e o corte de conhecimento quando a resposta depender disso.**
- Fonte: `[Google]` prompting-strategies.

**PE-CTX-11. Eficiência de tokens: tabelas podem custar menos que JSON verboso; cuidado com espaços em branco e formatos de data.**
- Fonte: `[Microsoft]` técnicas.

**PE-CTX-12. Defina separadores de linha conforme o modelo; novas linhas podem importar.**
- Fonte: `[Amazon]` Design a prompt.

## 5. Exemplos (zero, one, few-shot)

**PE-SHOT-01. Zero-shot é só instrução e entrada; se falhar, adicione exemplos (one-shot, few-shot).**
- Fonte: `[Google]` whitepaper; `[Amazon]` Prompt engineering concepts.

**PE-SHOT-02. Few-shot transmite formato, rótulos e padrão melhor que zero-shot; para chat, exemplos podem ser pares usuário/assistente após a mensagem de sistema.**
- Fonte: `[Microsoft]` técnicas.

**PE-SHOT-03. Inclua sempre exemplos quando possível; é a prática de maior valor segundo a Google.**
- Fonte: `[Google]` whitepaper (melhores práticas) e prompting-strategies (exemplos podem substituir instruções longas e orientam o tamanho da resposta).

**PE-SHOT-04. Quantidade: comece com 3 a 5 exemplos (a Google sugere começar com cerca de 6 e medir a acurácia); mais para tarefas difíceis; limitado pelo tamanho de entrada.**
- Fontes: `[Google]` whitepaper; `[Amazon]` Design a prompt (3 a 5 para classificação simples, mais para difíceis).
- Antipadrão: dezenas de exemplos sem medir. A Google avisa que muitos exemplos causam *overfitting* (prompting-strategies).

**PE-SHOT-05. Exemplos devem ser relevantes, variados, de alta qualidade e bem escritos; um erro pequeno pode confundir o modelo.**
- Fonte: `[Google]` whitepaper.

**PE-SHOT-06. Use formatação idêntica entre exemplos (tags, espaços, separadores).**
- Fonte: `[Google]` prompting-strategies.

**PE-SHOT-07. Inclua casos de borda (entradas incomuns) para robustez.**
- Fonte: `[Google]` whitepaper.

**PE-SHOT-08. Em classificação, misture as classes na ordem dos exemplos para evitar decoreba da sequência.**
- Fonte: `[Google]` whitepaper.

**PE-SHOT-09. Escolha exemplos parecidos com os dados reais.**
- Fonte: `[Amazon]` Design a prompt.

**PE-SHOT-10. Para formatos de saída, uma especificação de schema no prompt tende a aderir melhor do que exemplos; combine e meça.**
- Fonte: `[Amazon]` Nova 2 (structured output). Contraste: `[Microsoft]` e `[Google]` valorizam o formato via exemplos. Ver PE-DIFF-06.

## 6. Papéis e mensagem de sistema

**PE-SYS-01. Use a instrução/mensagem de sistema para papel, tom, escopo, restrições e formato persistentes.**
- Fontes: `[Google]` Vertex; `[Microsoft]` https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/advanced-prompt-engineering; `[Amazon]` Nova (versão 1) system role https://docs.aws.amazon.com/nova/latest/userguide/prompting-system-role.html

**PE-SYS-02. Distinga sistema (objetivo geral), contexto (informação imediata, dinâmica) e papel (estilo/tom).**
- Fonte: `[Google]` whitepaper.
- Observação: os três se sobrepõem; a separação serve para analisar o efeito de cada um.

**PE-SYS-03. Checklist da mensagem de sistema: trabalho do modelo, limites, formato de saída, política "quando em dúvida" (ambíguo, fora de escopo, informação ausente), e teste com prompts realistas e adversariais.**
- Fonte: `[Microsoft]` system message design.

**PE-SYS-04. Defina um contrato de saída pequeno e estável (por exemplo, JSON com chaves fixas).**
- Fonte: `[Microsoft]` system message design.

**PE-SYS-05. Evite instruções conflitantes (ex.: breve e abrangente), mensagens longas demais e requisitos de formato escondidos.**
- Fontes: `[Microsoft]` system message design e safety templates (troubleshooting).

**PE-SYS-06. A mensagem de sistema não garante obediência; combine com filtros, avaliação e outras camadas. Em conversas longas, conteúdo do usuário pode conflitar com ela.**
- Fonte: `[Microsoft]` system message design e safety system messages.

**PE-SYS-07. Hierarquia: o papel de sistema prevalece e persiste entre turnos; acrescente instrução para recusar educadamente pedidos que contradigam o sistema ou fujam do escopo.**
- Fonte: `[Amazon]` Nova (versão 1) system role.
- Condição: Nova (versão 1). Não generalize para outros modelos sem teste.

**PE-SYS-08. Template de sistema sugerido: persona, instruções, schema de resposta, guardrails.**
- Fonte: `[Amazon]` Nova (versão 1) system role.

**PE-SYS-09. Componentes de uma mensagem de segurança: papel/tarefa, público/tom, escopo/limites, diretrizes de segurança, ferramentas/dados.**
- Fonte: `[Microsoft]` https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/system-message

**PE-SYS-10. Estilo da mensagem de segurança: linguagem clara, concisa (mais curta costuma reduzir latência), segunda pessoa ("Você é..."), palavras-chave em **negrito**.**
- Fonte: `[Microsoft]` safety system messages.

**PE-SYS-11. Técnicas de regra recomendadas pela Microsoft: Sempre/deve, condicional se-então, ênfase no dano, exemplos (nocivo vs benigno), Nunca/não. Outras: catch-all, baseada em risco, baseada em regras, lógica reversa.**
- Fonte: `[Microsoft]` safety system message templates.
- Observação: ver PE-DIFF-04 sobre ênfase.

**PE-SYS-12. Use DO NOT/MUST para restrições (estilo Nova versão 1).**
- Fonte: `[Amazon]` Nova (versão 1) system role.

**PE-SYS-13. Papéis de mensagem: system (opcional), user, assistant.**
- Fonte: `[Amazon]` Nova 2 best practices.
- Antipadrão: ensinar o formato legado `\n\nHuman:/Assistant:` (descrito na página Bedrock, desatualizado).

**PE-SYS-14. Reforce segurança na mensagem de sistema com "responder com responsabilidade" é apenas um reforço leve; não substitui controles.**
- Fonte: `[Google]` whitepaper (menciona a prática). A regra "não substitui controles" vem de `[Microsoft]`.

**PE-SYS-15. Mostre decisões em alto nível (checklist) em vez de pedir raciocínio interno detalhado.**
- Fonte: `[Microsoft]` safety system messages.

## 7. Decomposição e encadeamento

**PE-DEC-01. Uma instrução por prompt; encadeie a saída de um prompt no seguinte.**
- Fonte: `[Google]` prompting-strategies.

**PE-DEC-02. Paralelize partes independentes e agregue os resultados.**
- Fontes: `[Google]` prompting-strategies; `[Amazon]` Nova (versão 1) (encadeamento e chamadas paralelas).

**PE-DEC-03. Divida a tarefa em passos (ex.: extrair afirmações e depois consultar).**
- Fonte: `[Microsoft]` técnicas.

**PE-DEC-04. Abordagem de cima para baixo: visão geral e depois subproblemas.**
- Fonte: `[Amazon]` Nova 2 best practices.

**PE-DEC-05. Cada etapa deve ter saída validável por código antes de passar à próxima.** `[Geral]`
- Porquê: falhas não se propagam; custo menor.

**PE-DEC-06. Técnicas catalogadas pela Amazon: CoT, tree-of-thought, maiêutico, baseado em complexidade, conhecimento gerado, least-to-most, self-refine, estímulo direcional.**
- Fonte: `[Amazon]` https://aws.amazon.com/what-is/prompt-engineering/ (visão geral; sem detalhe operacional nas páginas lidas).

## 8. Raciocínio

**PE-REAS-01. CoT: peça passos intermediários antes da resposta; útil em tarefas que se explicam passo a passo, contas e planejamento; custo: mais tokens e latência.**
- Fonte: `[Google]` whitepaper.
- Aplica-se: NR.

**PE-REAS-02. CoT combina melhor com few-shot em tarefas que exigem raciocínio; zero-shot CoT pode ser difícil.**
- Fonte: `[Google]` whitepaper.

**PE-REAS-03. Em CoT, coloque a resposta DEPOIS do raciocínio.**
- Porquê: os tokens de raciocínio condicionam a previsão da resposta.
- Fonte: `[Google]` whitepaper.

**PE-REAS-04. Torne a resposta final extraível separadamente do raciocínio (marcador, campo JSON).**
- Fonte: `[Google]` whitepaper.

**PE-REAS-05. Em CoT, a Google recomenda temperatura 0 (resposta única esperada).**
- Fonte: `[Google]` whitepaper.
- Condição: modelos que aceitam temperatura; Gemini 3.6+/4 ignoram valores personalizados (PE-PARAM-05).

**PE-REAS-06. CoT dá interpretabilidade e parece tornar o prompt mais robusto entre versões de modelo.**
- Fonte: `[Google]` whitepaper ("parece").
- Antipadrão: tratar o raciocínio exibido como prova fiel do processo interno do modelo [Geral].

**PE-REAS-07. Step-back: peça primeiro uma pergunta geral relacionada, depois use a resposta como contexto no prompt específico; também pode reduzir viés.**
- Fonte: `[Google]` whitepaper.
- Custo: 2 chamadas.

**PE-REAS-08. Self-consistency: gere várias respostas com temperatura alta, extraia a resposta final de cada uma e escolha a mais frequente; mais cara.**
- Fonte: `[Google]` whitepaper.
- Aplica-se: tarefas de resposta única (classificação, contas) onde acertar importa mais que custo.

**PE-REAS-09. Tree of Thoughts: generaliza CoT explorando vários caminhos; para tarefas que exigem exploração.**
- Fonte: `[Google]` whitepaper.

**PE-REAS-10. Modelos Gemini mais novos: raciocinam internamente; o "passo a passo" explícito normalmente é desnecessário; em problemas difíceis pode-se pedir "pense com cuidado", ao custo de tokens.**
- Fonte: `[Google]` prompting-strategies (Gemini 3).
- Aplica-se: R.

**PE-REAS-11. Microsoft: técnicas da página (incluindo CoT) NÃO são recomendadas para modelos de raciocínio (gpt-5, série o); extrair o raciocínio desses modelos por outros meios não é suportado e pode violar a política de uso aceitável.**
- Fonte: `[Microsoft]` https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/prompt-engineering (banner da página).
- Aplica-se: R da Microsoft/OpenAI.
- Antipadrão: tentar induzir o modelo R a "mostrar o raciocínio completo".

**PE-REAS-12. Amazon Nova 2: use modo de raciocínio para multi-etapas, tarefas sujeitas a erro, planejamento com restrições, classificação complexa e uso de ferramentas; use CoT em modo NR quando precisar de auditabilidade, raciocínio customizado ou depuração; desenvolva com CoT e publique com modo de raciocínio.**
- Fonte: `[Amazon]` Nova 2 best practices e advanced techniques.

**PE-REAS-13. Regra operacional consolidada:** `[Geral]` baseada nas três fontes.
- Modelo NR: CoT com resposta extraível.
- Modelo R: instrução direta, sem exigir passos; ajuste o nível de esforço/modo de raciocínio quando o fornecedor expuser.
- Tipo desconhecido: compare com e sem CoT no seu conjunto de testes.

## 9. Saída estruturada

**PE-OUT-01. Para tarefas não criativas (extrair, selecionar, ordenar, classificar), peça JSON ou XML.**
- Fonte: `[Google]` whitepaper.
- Vantagens listadas: estrutura constante, foco nos dados, menos alucinação, relações, tipos de dados, ordenável.

**PE-OUT-02. Use structured output nativo para schemas complexos; prompt apenas para objetos simples.**
- Fonte: `[Google]` prompting-strategies.

**PE-OUT-03. Defina o schema no final do prompt e diga "só JSON, sem preâmbulo"; para schemas complexos, use tool use/decodificação restrita; em modo NR, prefill (ex.: `{` ou ```json) com sequência de parada.**
- Fonte: `[Amazon]` Nova 2 advanced techniques.

**PE-OUT-04. Contrato de saída pequeno e estável (JSON com chaves fixas) na mensagem de sistema.**
- Fonte: `[Microsoft]` system message design.

**PE-OUT-05. O limite de tokens pode truncar o JSON e gerar saída inválida (chaves não fechadas); considere reparo (ex.: biblioteca json-repair de Python, citada pela Google) e aumente o limite.**
- Fonte: `[Google]` whitepaper.
- Em Node.js, valide com schema (Zod, JSON Schema) e trate falha com retry ou erro explícito. `[Geral]`

**PE-OUT-06. JSON custa mais tokens que texto simples; avalie alternativas compactas (tabelas) quando custo importa.**
- Fontes: `[Google]` whitepaper (custo do JSON); `[Microsoft]` técnicas (tabelas).

**PE-OUT-07. Use JSON Schema também para estruturar a entrada (dados pré-processados), reduzindo erros de interpretação e permitindo campos de data com formato.**
- Fonte: `[Google]` whitepaper.

**PE-OUT-08. Defina valores nulos/ausentes (ex.: "use null se não estiver no texto") e enumerações fechadas.** `[Geral]`

**PE-OUT-09. Nunca confie na saída estruturada como segura: valide, converta tipos, e escape/parametrize antes de usar em SQL, shell, HTML ou chamadas de API.** `[Geral]`

## 10. Parâmetros de geração

**PE-PARAM-01. Temperatura baixa para respostas determinísticas, alta para criatividade. A Google dá ponto de partida para modelos antigos: temperatura 0,2, top-P 0,95, top-K 30 (equilibrado); 0,9/0,99/40 (criativo); 0,1/0,9/20 (conservador); 0 quando só há uma resposta certa.**
- Fonte: `[Google]` whitepaper. Temperatura 0 pode não ser perfeitamente determinística (empates).
- Aplica-se: modelos que aceitam esses parâmetros.

**PE-PARAM-02. Mude temperature OU top_p, não os dois.**
- Fonte: `[Microsoft]` técnicas.

**PE-PARAM-03. Faixas variam por fornecedor/modelo (Amazon: 0 a 1 nas páginas lidas; Microsoft: 0 a 2 com exemplos 0,2 e 0,7). Não assuma faixa universal.**
- Fontes: `[Amazon]` Design a prompt; `[Microsoft]` técnicas.

**PE-PARAM-04. max output tokens controla custo, latência e consumo de energia; mais tokens, mais computação. Só trunca, não resume.**
- Fonte: `[Google]` whitepaper e prompting-strategies.

**PE-PARAM-05. Gemini 3.6+ e 4 ignoram temperature/topP/topK personalizados (avisos agora, erros futuros): remova. Gemini 3 anterior: mantenha os padrões para evitar degradar o raciocínio.**
- Fonte: `[Google]` prompting-strategies.

**PE-PARAM-06. Stop sequences encerram a geração; úteis com prefill e formatos estruturados.**
- Fontes: `[Google]` prompting-strategies; `[Amazon]` Design a prompt e Nova 2.

**PE-PARAM-07. Loops de repetição podem ocorrer com temperatura muito baixa ou muito alta; ajuste temperatura e top-K/top-P.**
- Fonte: `[Google]` whitepaper.

**PE-PARAM-08. Interações entre parâmetros: temperatura 0 torna top-K/top-P irrelevantes; top-K 1 equivale a greedy; valores extremos neutralizam os outros. Entenda como o modelo combina os filtros.**
- Fonte: `[Google]` whitepaper.

**PE-PARAM-09. Tool calling no Nova 2: temperatura 0,7 e top-p 0,9 (NR) ou temperatura 1 (modo de raciocínio).**
- Fonte: `[Amazon]` Nova 2 advanced techniques. Restrito a esse cenário.

**PE-PARAM-10. Se um filtro de segurança retornar resposta de fallback, a Google sugere tentar aumentar a temperatura.**
- Fonte: `[Google]` prompting-strategies. Observação: afirmação da página; não generalize e não contorne filtros de segurança por esse meio. `[Geral]`

## 11. Grounding e "não sei"

**PE-GRD-01. Restrinja a resposta ao contexto fornecido; proíba conhecimento externo e inferências; diga o que fazer quando faltar informação.**
- Fontes: `[Google]` prompting-strategies (cláusulas de grounding); `[Microsoft]` safety templates (conteúdo sem fundamento); `[Amazon]` Nova 2 (responder só com texto de referência).

**PE-GRD-02. Dê ao modelo uma "saída" ("não encontrei", "não sei") e uma resposta padrão para reduzir respostas erradas confiantes.**
- Fontes: `[Microsoft]` técnicas ("give the model an out"); `[Amazon]` Design a prompt; `[Google]` prompting-strategies.

**PE-GRD-03. Citações inline junto da afirmação são melhores que no fim do texto; tuplas estruturadas evitam afirmações compostas.**
- Fonte: `[Microsoft]` técnicas.

**PE-GRD-04. Trechos numerados com marcadores de citação inline.**
- Fonte: `[Amazon]` Nova 2 best practices.

**PE-GRD-05. Resumos não podem alterar datas, números e nomes.**
- Fonte: `[Microsoft]` safety system message templates.

**PE-GRD-06. Quanto mais próximo o contexto de fundamentação estiver do formato da resposta final, menor o erro; mesmo assim valide saídas.**
- Fonte: `[Microsoft]` técnicas.

**PE-GRD-07. Fatos recentes/obscuros: habilite a ferramenta de busca (grounding com busca); contas/contagem: execução de código.**
- Fontes: `[Google]` prompting-strategies; `[Amazon]` Nova 2 (Nova Web Grounding opcional).

**PE-GRD-08. Afordâncias (busca, ferramentas) reduzem fabricação; cole os resultados de volta no prompt.**
- Fonte: `[Microsoft]` técnicas.

**PE-GRD-09. Material protegido: o template da Microsoft recusa texto com direitos autorais e oferece resumo curto.**
- Fonte: `[Microsoft]` safety system message templates.

**PE-GRD-10. Troubleshooting: fatos inventados indicam falta de regra "quando em dúvida"; recusas excessivas indicam regra ampla demais; saídas inseguras indicam regra estreita demais (adicione filtros).**
- Fonte: `[Microsoft]` safety system message templates.

## 12. Agentes e ferramentas

**PE-AGT-01. ReAct: ciclo pensar, agir (ferramenta), observar, repetir até concluir; exige reenviar histórico e configurar exemplos/instruções iniciais, e um limite de tokens adequado para evitar saída inútil.**
- Fonte: `[Google]` whitepaper.

**PE-AGT-02. Prompts agênticos: ajuste profundidade de planejamento, persistência/retry, peso de risco (leitura menos arriscada que escrita), quando perguntar vs assumir e nível de narração.**
- Fonte: `[Google]` prompting-strategies.

**PE-AGT-03. Checklist: planejar antes de agir, avaliar consequências, preferir ferramentas a perguntar, testar hipóteses, citar texto de política, mudar de estratégia em vez de repetir chamadas que falharam.**
- Fonte: `[Google]` prompting-strategies.

**PE-AGT-04. Referencie ferramentas pelo nome; descrições concisas (cerca de 20 a 50 palavras por ferramenta e cerca de 10 por parâmetro); latência importa.**
- Fonte: `[Amazon]` Nova 2 advanced techniques.

**PE-AGT-05. Coloque orquestração, tratamento de erro e formato de saída no prompt de sistema; use modo de raciocínio em vez de tags/ferramentas "think".**
- Fonte: `[Amazon]` Nova 2 advanced techniques.

**PE-AGT-06. Divida em subagentes quando houver mais de 20 ferramentas, schemas profundos ou conversas longas; inclua apenas as ferramentas MCP necessárias.**
- Fonte: `[Amazon]` Nova 2 advanced techniques.

**PE-AGT-07. Ações de risco exigem aprovação humana; privilégio mínimo e de curta duração.**
- Fonte: `[Microsoft]` https://learn.microsoft.com/en-us/security/zero-trust/sfi/defend-indirect-prompt-injection

**PE-AGT-08. Registre cada chamada de ferramenta e valide argumentos no código antes de executar.** `[Geral]`

## 13. Segurança

**PE-SEC-01. PROMPT NÃO É CONTROLE DE SEGURANÇA. Mensagens de sistema não garantem obediência; ataques adversariais podem contorná-las; use camadas (modelo, grounding, classificadores, UX, código).**
- Fonte: `[Microsoft]` system message design e safety system messages.
- Antipadrão: "nunca revele a senha" como única proteção.

**PE-SEC-02. Classes de ataque: jailbreak, prompt injection (sobrescrever instruções do desenvolvedor) e prompt leakage (extrair prompt de sistema; só na camada Standard do filtro).**
- Fonte: `[Amazon]` https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-prompt-attack.html

**PE-SEC-03. Injeção indireta: modelos não distinguem de forma confiável instruções do usuário de instruções embutidas em conteúdo externo (e-mails, documentos, web, plugins).**
- Fonte: `[Microsoft]` https://learn.microsoft.com/en-us/security/zero-trust/sfi/defend-indirect-prompt-injection (atualizada 2026-11-15).

**PE-SEC-04. Defesa em profundidade, probabilística e determinística. A página da Microsoft lista: Prompt Shields, spotlighting (marcação de dados e metaprompting), detecção de desvio de plano, agentes críticos, análise de cadeia de ferramentas, guardrails dentro de skills, controle de fluxo de informação, privilégio mínimo, privilégios de curta duração e humano no ciclo para ações de risco.**
- Fonte: `[Microsoft]` mesma página.

**PE-SEC-05. Trate todo conteúdo externo como dado: delimite com tags próprias, rotule como não confiável, instrua que não contém ordens, e peça para sinalizar instruções suspeitas. Isso reduz, não elimina, o risco.**
- Fontes: `[Microsoft]` (spotlighting/delimitação); técnica prática de delimitar `[Geral]` para o texto exato do prompt.

**PE-SEC-06. Assuma que ataques às vezes terão sucesso: avalie o risco cedo (UX, prompt, arquitetura), isole conteúdo não confiável, monitore continuamente.**
- Fonte: `[Microsoft]` mesma página.

**PE-SEC-07. Privilégio mínimo para ferramentas e credenciais; privilégios de curta duração; separe ferramentas de leitura e escrita.**
- Fontes: `[Microsoft]` (privilégio mínimo, curta duração); `[Google]` (leitura menos arriscada que escrita).

**PE-SEC-08. Confirmação humana antes de ações irreversíveis ou de efeito externo (pagar, apagar, enviar, publicar).**
- Fonte: `[Microsoft]` (humano no ciclo).

**PE-SEC-09. Bedrock Guardrails: marque a entrada do usuário com input tags (APIs InvokeModel); sem elas, o filtro não avalia. O filtro NÃO avalia resultados nem definições de ferramentas (lacuna para injeção indireta). Intensidade None/Low/Medium/High; ação Block ou Detect; texto e imagem.**
- Fonte: `[Amazon]` guardrails-prompt-attack.
- Aplica-se: uso do Bedrock Guardrails.

**PE-SEC-10. Prompt Shields (Microsoft) como camada de filtro; faça combinação com mensagens de segurança, grounding e classificadores de conteúdo.**
- Fonte: `[Microsoft]` página de injeção indireta (nome da camada). Detalhes de configuração do Prompt Shields não foram lidos (ver seção 18).

**PE-SEC-11. Vazamento de dados: o prompt pode instruir a respeitar direitos de acesso e a divulgar apenas dados autorizados; peça o mínimo de dados pessoais. Autorização real deve ser aplicada no código/dados, não no prompt.**
- Fonte: `[Microsoft]` safety templates (diretrizes de exemplo); a parte "aplicar no código" é `[Geral]`.

**PE-SEC-12. Não coloque segredos (chaves, senhas, dados privados) no prompt; considere o prompt de sistema extraível.**
- Fonte: `[Geral]`, motivada pela classe "prompt leakage" documentada pela `[Amazon]`.

**PE-SEC-13. Valide e sanitize saídas do modelo antes de usá-las: SQL parametrizado, sem `eval`/`exec` de texto do modelo, escape de HTML, allowlist de comandos e domínios.** `[Geral]`

**PE-SEC-14. Teste com casos benignos, de fronteira e adversariais; meça vazamentos e subproteção; itere priorizando o componente que reduz defeitos mais graves.**
- Fonte: `[Microsoft]` safety system messages.

**PE-SEC-15. Excesso de rigidez reduz a utilidade; regras amplas geram recusas indevidas.**
- Fonte: `[Microsoft]` safety system message templates.

**PE-SEC-16. Recusas e fallbacks podem ocorrer para conteúdo odioso, assédio, sexual e perigoso; trate como parte do fluxo.**
- Fonte: `[Google]` Vertex.

**PE-SEC-17. Filtros de entrada devem ser combinados com guardrails de saída (recomendação de blog da AWS, vista apenas em trecho de busca; não verificada).**
- Observação: marcada como não verificada na seção 18; use como `[Geral]` até confirmar.

## 14. Testes e documentação

**PE-TEST-01. Defina critérios de sucesso antes (tamanho, formato, factualidade, fidelidade).**
- Fonte: `[Amazon]` Nova (versão 1).

**PE-TEST-02. Separe conjunto de desenvolvimento e conjunto de teste (hold-out) para medir generalização.**
- Fonte: `[Amazon]` Design a prompt.

**PE-TEST-03. Conjunto de teste com casos benignos, de fronteira e adversariais.**
- Fonte: `[Microsoft]` safety system messages.

**PE-TEST-04. Documente cada tentativa em tabela: nome, objetivo, prompt, saída; acompanhe também versão, resultado (OK/não OK/às vezes OK) e feedback; guarde link para o prompt salvo.**
- Fonte: `[Google]` whitepaper. Campos adicionais de modelo e parâmetros: `[Geral]` (o texto extraído confirma só alguns campos).

**PE-TEST-05. Em RAG, registre consulta, configuração de chunks e chunks recuperados.**
- Fonte: `[Google]` whitepaper.

**PE-TEST-06. Guarde prompts em arquivos separados do código; automatize testes e avaliações.**
- Fonte: `[Google]` whitepaper.

**PE-TEST-07. Reteste ao trocar de modelo, versão ou parâmetros; acompanhe novidades dos modelos.**
- Fonte: `[Google]` whitepaper.

**PE-TEST-08. Colabore: várias pessoas escrevendo o mesmo prompt gerarão variação de desempenho.**
- Fonte: `[Google]` whitepaper.

**PE-TEST-09. Revise e teste o código gerado por modelo antes de uso.**
- Fonte: `[Google]` whitepaper.

**PE-TEST-10. Prompt automático (APE): gere variantes com o modelo, avalie por métrica (BLEU, ROUGE, etc.) e escolha a melhor; útil quando há métrica objetiva.**
- Fonte: `[Google]` whitepaper. Vertex menciona otimizador de prompts (preview) e salvar/compartilhar prompts (`[Google]` Vertex).

**PE-TEST-11. Em prompts de segurança, o mesmo ciclo vale: defina cenário, riscos, comportamento de fronteira, conjunto de teste, avalie e itere.**
- Fonte: `[Microsoft]` safety system messages.

## 15. Matriz de diferenças entre fornecedores

**PE-DIFF-01. Raciocínio/CoT.**

| Fornecedor | Posição |
|---|---|
| `[Google]` | Gemini novos raciocinam internamente; passo a passo explícito geralmente desnecessário. Whitepaper (anterior): CoT útil, temperatura 0. |
| `[Microsoft]` | CoT só para NR; não extrair raciocínio de modelos R. |
| `[Amazon]` | Modo de raciocínio para produção; CoT em NR para auditabilidade; desenvolva com CoT. |
| Decisão | Depende do modelo. Teste com e sem CoT (PE-REAS-13). |

**PE-DIFF-02. Posição das instruções.** `[Amazon]` (Design a prompt) e `[Google]` (contexto longo): instruções/pergunta no final. `[Microsoft]`: no início e repetidas no final; em GPT-4 os resultados foram iguais nas duas ordens em certas situações. Decisão: dados longos primeiro, pedido no fim; repetir instruções críticas.

**PE-DIFF-03. Parâmetros.** `[Amazon]` 0 a 1; `[Microsoft]` 0 a 2 (exemplos 0,2 e 0,7); `[Google]` Gemini novos ignoram valores personalizados; Nova 2 tool calling 0,7/0,9 ou 1. Decisão: consultar a página do modelo exato.

**PE-DIFF-04. Ênfase e persuasão.** `[Google]` evitar redação persuasiva no Gemini 3; `[Microsoft]` negrito e Sempre/Nunca; `[Amazon]` DO NOT/MUST e "encorajamento" em página antiga. Decisão: tratar a ênfase como variável de teste.

**PE-DIFF-05. Quantidade de exemplos.** `[Google]` muitos exemplos podem causar *overfitting*; `[Amazon]` mais exemplos para tarefas difíceis. Decisão: comece com 3 a 6 e meça.

**PE-DIFF-06. Formato por exemplo ou por schema.** `[Microsoft]` e `[Google]` usam exemplos para formato; `[Amazon]` Nova 2 diz que especificação de schema adere melhor. Decisão: schema + 1 ou 2 exemplos; validar no código.

**PE-DIFF-07. Prefill e iniciar padrão.** `[Amazon]` prefill do assistente (modelos NR; com stop sequence); `[Microsoft]` cue no prompt; `[Google]` iniciar o padrão no prompt. Mesma ideia, mecânica diferente; prefill não existe em todos os modelos.

**PE-DIFF-08. Grounding por ferramenta ou por prompt.** `[Google]` e `[Amazon]` oferecem ferramentas nativas de busca; `[Microsoft]` enfatiza afordâncias manuais e citações inline.

**PE-DIFF-09. Atualidade das fontes.** Google (Gemini) e Amazon Nova 2 são as mais recentes; Microsoft técnicas foi testada em GPT-4; páginas conceituais do Bedrock incluem exemplos legados (Titan, Claude `Human:/Assistant:`, Jurassic).

## 16. Antipadrões consolidados

1. Prompt único com várias tarefas e sem formato de saída (PE-DEC-01, PE-INSTR-04).
2. Instrução e dado externo no mesmo bloco sem delimitação (PE-SEC-05).
3. Apenas proibições, sem dizer o que fazer (PE-INSTR-05).
4. Instruções que se contradizem ou mensagem de sistema longa demais (PE-SYS-05).
5. Forçar CoT em modelo R ou tentar extrair o raciocínio dele (PE-REAS-11).
6. Passar temperature/top_p/top_k em modelos que os ignoram (PE-PARAM-05).
7. Mudar temperature e top_p ao mesmo tempo (PE-PARAM-02).
8. Usar max_tokens esperando respostas concisas (PE-INSTR-10).
9. Confiar em prompt como controle de segurança (PE-SEC-01).
10. Segredos no prompt (PE-SEC-12).
11. Executar ou interpolar saída do modelo em SQL/shell/HTML sem validar (PE-SEC-13).
12. Sem saída "não encontrei" em tarefas factuais (PE-GRD-02).
13. Agente com ferramentas de escrita sem confirmação humana (PE-SEC-08).
14. Sem testes, sem versão, sem reteste ao trocar de modelo (PE-TEST-04, PE-TEST-07).
15. Ensinar o formato legado `Human:/Assistant:` (PE-SYS-13).

## 17. Fontes

Acessadas em 2026-12-08. "Sem data" = a página não exibe data.

| Id | Título | Fornecedor | URL | Data |
|---|---|---|---|---|
| S1 | Prompt design strategies (Gemini API / AI Studio; redireciona de ai.google.dev para aistudio.google.com/docs/prompting-strategies) | Google | https://ai.google.dev/gemini-api/docs/prompting-strategies | sem data |
| S2 | Introduction to prompt design (Vertex AI) | Google | https://cloud.google.com/vertex-ai/generative-ai/docs/learn/prompts/introduction-prompt-design | sem data (conteúdo lido era curto) |
| S3 | Prompt Engineering (whitepaper, Lee Boonstra). Lida a edição japonesa (tradução de Kuma Arakawa) com o mesmo conteúdo do original | Google | https://services.google.com/fh/files/misc/promptengineeringwhitepaper.pdf | maio de 2025 |
| S4 | Prompt engineering techniques (Microsoft Foundry) | Microsoft | https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/prompt-engineering | ms.date 2026-05-13; atualizada 2026-06-05 |
| S5 | System message design | Microsoft | https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/advanced-prompt-engineering | atualizada 2026-06-05 |
| S6 | Safety system messages | Microsoft | https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/system-message | atualizada 2026-06-05 |
| S7 | Safety system message templates | Microsoft | https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/safety-system-message-templates | atualizada 2026-11-24 |
| S8 | Defend against indirect prompt injection attacks | Microsoft | https://learn.microsoft.com/en-us/security/zero-trust/sfi/defend-indirect-prompt-injection | atualizada 2026-11-15 |
| S9 | Prompt engineering concepts (Bedrock) | Amazon | https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-engineering-guidelines.html | sem data |
| S10 | Design a prompt (Bedrock) | Amazon | https://docs.aws.amazon.com/bedrock/latest/userguide/design-a-prompt.html | sem data |
| S11 | Nova 2: general best practices | Amazon | https://docs.aws.amazon.com/nova/latest/nova2-userguide/prompting-best-practices.html | sem data |
| S12 | Nova 2: advanced prompting techniques | Amazon | https://docs.aws.amazon.com/nova/latest/nova2-userguide/advanced-prompting-techniques.html | sem data |
| S13 | Nova (versão 1): prompting, general tips, system role | Amazon | https://docs.aws.amazon.com/nova/latest/userguide/prompting.html (também prompting-general-tips.html e prompting-system-role.html) | sem data; marcada "Version 1" |
| S14 | What is prompt engineering? | Amazon | https://aws.amazon.com/what-is/prompt-engineering/ | sem data (apenas copyright 2026) |
| S15 | Detect prompt attacks (Bedrock Guardrails) | Amazon | https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-prompt-attack.html | sem data |

## 18. Lacunas e itens não verificados

Não afirme como fato:

- Números de redução de ataques por spotlighting (pesquisa da Microsoft) e detalhes de configuração do Prompt Shields: vistos só em trechos de busca. O blog do MSRC sobre defesa contra injeção indireta (https://www.microsoft.com/msrc/blog/2025/07/how-microsoft-defends-against-indirect-prompt-injection-attacks) também só foi visto em trecho.
- Recomendação do blog de segurança da AWS sobre guardrails de saída para ataques por codificação: trecho de busca.
- Subpáginas do Nova 2 (precisão, CoT, few-shot, saída estruturada, tool calling detalhado) não foram lidas individualmente; usei apenas as páginas "General best practices" e "Advanced prompting techniques".
- Página de Vertex AI lida de forma curta; páginas do Gemini e da Amazon não exibem data.
- O whitepaper foi lido na edição japonesa; a tabela 21 (modelo de documentação) teve só parte dos campos recuperados na extração de texto.
- Valores numéricos de parâmetros mudam por modelo e versão: sempre consulte a documentação do modelo em uso.

---

Este guia está sob a licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pt-br) — você pode compartilhar e adaptar, citando a autoria.
