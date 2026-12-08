Par LLM: ../LLMs/DEPLOY.md — mantenha ambos sincronizados.

# Primeiro deploy interativo

Você roda os comandos na VM, cola a saída aqui, e o Claude confere e manda o próximo passo. Nada destrutivo acontece sem
você confirmar por escrito.

**Destino:** K3s (1 nó) na sua VM, com o Caddy do host fazendo HTTPS para `ready-for-production.newtonlomar.com.br` e
encaminhando para `127.0.0.1:30080`. As imagens vêm do GHCR (`ghcr.io/newtonlomar/rfp-park-{api,worker,web}`) e são multi-arquitetura (`linux/amd64` e `linux/arm64`), então funcionam em VM x86_64 e aarch64 (Oracle Ampere); outras arquiteturas: pare e avise.

## Fluxo

```mermaid
flowchart LR
  S0["0 Coletar infos<br/>(só leitura)"] --> S1["1 Instalar K3s"]
  S1 --> S2["2 Namespace + secrets"]
  S2 --> S3["3 Aplicar manifests"]
  S3 --> S4["4 Caddy + DNS + HTTPS"]
  S4 --> S5["5 Smoke test"]
  subgraph cada passo
    direction LR
    A["Você roda<br/>os comandos"] --> B["Cola a saída<br/>(sem segredos)"] --> C["Claude confere<br/>e responde"]
  end
```

## Status dos passos

| Passo | O que acontece                                                                                                      | Risco                                     | Status     |
| ----- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ---------- |
| 0     | Coleta de infos (SO, RAM, Docker, Caddy, portas, DNS)                                                               | 🟢 só leitura                             | ⬜ a fazer |
| 1     | Instala K3s fixado, sem Traefik, NodePort só em loopback                                                            | 🟡 muda a VM (Docker e apps seguem)       | ⬜ a fazer |
| 2     | Cria namespace e 4 secrets: admin do Postgres, usuário da API, Redis e chave do cookie (valores nunca vão pro chat) | 🟡 cria recursos                          | ⬜ a fazer |
| 3     | Aplica manifests com imagens `sha-<curto>`                                                                          | 🟡 sobe Postgres, Redis, API, web, worker | ⬜ a fazer |
| 4     | Bloco do Caddy, `caddy validate` + `reload`, HTTPS                                                                  | 🟠 mexe no Caddyfile (com backup)         | ⬜ a fazer |
| 5     | Smoke test e plano de rollback                                                                                      | 🟢 leitura                                | ⬜ a fazer |

Legenda: 🟢 seguro, 🟡 altera a VM mas reversível, 🟠 atenção, 🔴 destrutivo (sempre com confirmação explícita).

## Regras

- **Nunca cole senhas, tokens, chaves, `k3s.yaml`, `node-token`** ou o Caddyfile completo dos outros apps. Troque por `***`.
- Cada passo vem com "o que você deve ver" e "como desfazer".
- Os outros dois apps não são tocados.

## Comece agora: Passo 0 (só leitura)

Rode este bloco na VM e cole **toda** a saída na conversa (revise antes: tire IPs/domínios se quiser).

```bash
echo "### OS";       cat /etc/os-release | head -4; uname -srm
echo "### CPU/RAM";  nproc; free -h; swapon --show
echo "### DISK";     df -h / /var /var/lib 2>/dev/null
echo "### CGROUP";   stat -fc %T /sys/fs/cgroup   # cgroup2fs = v2 (bom)
echo "### DOCKER";   docker version --format '{{.Server.Version}}' 2>&1; docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
echo "### CADDY";    caddy version 2>&1; systemctl is-active caddy 2>&1; systemctl status caddy --no-pager 2>&1 | head -5; ls -la /etc/caddy 2>&1
echo "### LISTEN";   sudo ss -tlnp
echo "### FIREWALL"; (sudo ufw status verbose 2>&1 | head -20); (sudo nft list ruleset 2>&1 | head -40); (sudo iptables -S 2>&1 | head -30)
echo "### K3S?";     command -v k3s kubectl 2>&1; systemctl is-active k3s 2>&1
echo "### DNS";      dig +short A ready-for-production.newtonlomar.com.br; dig +short AAAA ready-for-production.newtonlomar.com.br; curl -4 -s https://ifconfig.me; echo
echo "### SYSCTL";   sysctl net.ipv4.ip_forward net.ipv4.conf.all.route_localnet 2>&1
```

Responda também, em texto:

- Qual provedor da VM? Existe firewall/security group no painel (quais portas abertas)?
- O repositório `ready-for-production-nodejs` é público? Os pacotes do GHCR são públicos?
- O Caddy roda via systemd ou em container Docker? Onde fica o Caddyfile?

Modelo para colar:

```text
PASSO 0 SAÍDA
Redigido: sim (sem segredos)
--- saída ---
<cole aqui>
--- notas ---
<algo estranho que você notou>
```

## Detalhes

Todos os comandos, a tabela de decisão, o troubleshooting, o rollback e os deploys contínuos estão em
[`../LLMs/DEPLOY.md`](../LLMs/DEPLOY.md) (em inglês, escrito para o Claude conduzir você).
