Par LLM: ../LLMs/DEPLOY.md — mantenha ambos sincronizados.

# Primeiro deploy interativo

Você roda os comandos na VM, cola a saída aqui, e o Claude confere e manda o próximo passo. Nada destrutivo acontece sem
você confirmar por escrito.

**Destino:** K3s (1 nó) na sua VM, com o Caddy do host (systemd ou container Docker, com ou sem uma CDN como a Cloudflare na frente) fazendo HTTPS para o seu hostname (`park.example.com` abaixo) e
encaminhando para `127.0.0.1:30080`. As imagens vêm do GHCR (`ghcr.io/newtonlomar/rfp-park-{api,worker,web}`) e são multi-arquitetura (`linux/amd64` e `linux/arm64`), então funcionam em VM x86_64 e arm64 (aarch64); outras arquiteturas: pare e avise.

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

## Os passos

| Passo | O que acontece                                                                                                                            | Risco                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 0     | Coleta de infos (SO, RAM, Docker, Caddy, portas, DNS)                                                                                     | 🟢 só leitura                             |
| 1     | Regra do ufw para os pods, K3s fixado (ex.: `v1.37.3+k3s1`), secrets criptografados, sem Traefik, NodePort só em loopback                 | 🟡 muda a VM (Docker e apps seguem)       |
| 2     | Cria namespace e 4 secrets (`openssl rand -hex`): admin do Postgres, usuário da API, Redis e chave do cookie (valores nunca vão pro chat) | 🟡 cria recursos                          |
| 3     | Aplica manifests com imagens `sha-<curto>`                                                                                                | 🟡 sobe Postgres, Redis, API, web, worker |
| 4     | Bloco do Caddy (validate + reload, no container se for Docker), certificado (Let's Encrypt ou origin certificate da CDN), HTTPS           | 🟠 mexe no Caddyfile (com backup)         |
| 5     | Smoke test, rollout de nova tag e plano de rollback. Disco: instale o `vm-disk` (veja abaixo)                                             | 🟢 leitura                                |

Legenda: 🟢 seguro, 🟡 altera a VM mas reversível, 🟠 atenção, 🔴 destrutivo (sempre com confirmação explícita).

## Dicas e armadilhas comuns

- **Saída (egress) bloqueada por padrão**: os pods só falam com o DNS e entre si (web → API, API/worker → Postgres e Redis). Antes do `apply`, confira o rótulo do DNS: `kubectl -n kube-system get pods -l k8s-app=kube-dns` tem que listar o CoreDNS. Depois do `apply`, abra o site e teste os lockers (banco) e a montanha-russa (Redis). Se quebrar: `kubectl -n rfp-park delete networkpolicy default-deny-egress`.
- **`sudo docker`**: se você não está no grupo `docker`, use `sudo docker ...` no Passo 0.
- **Caddy em container** com `network_mode: host`: não há binário/serviço `caddy` no host, mas o `ss -tlnp` mostra `caddy` na 443 sem `docker-proxy`. Aí `127.0.0.1:30080` funciona; coloque o arquivo do parque na pasta do `import` e valide/recarregue **dentro do container**:
  `sudo docker exec <caddy> caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo docker exec <caddy> caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`
- **Com uma CDN como a Cloudflare na frente** (e o Caddy do host com `auto_https off` ou porta 80 fechada): use um **Origin Certificate** só para o hostname do parque (na Cloudflare, modo SSL **Full (strict)**), `.pem` com 0644 e `.key` com 0600 na pasta de certificados que o container monta, e restrinja a 443 às faixas de IP da CDN no firewall. Confira o par: `diff <(openssl x509 -in X.pem -noout -pubkey) <(openssl pkey -in X.key -pubout)`. DNS A proxied (nuvem laranja). O IP do visitante vem de `header_up X-Forwarded-For {http.request.header.CF-Connecting-IP}`, seguro **só se** o firewall admitir apenas a CDN na 443. Sem CDN: Caddy com ACME e `{remote_host}` (o arquivo `caddy/ready-for-production.caddy` já vem assim, com a variante da CDN comentada). Avisos de OCSP stapling do origin cert são inofensivos.
- **ufw** com política de roteamento DROP: antes do K3s, `sudo ufw allow in on cni0 from 10.42.0.0/16 comment 'k3s pods'` (mais estreita que a dos docs do K3s, presa à interface `cni0`). Ruído `[UFW BLOCK]` de IPv6 (ICMPv6 tipo 133, `ff02::2`) em `cni0` é normal. Algumas imagens de nuvem trazem `/etc/iptables/rules.v4` com regras `REJECT`: confira `INPUT`/`FORWARD`.
- **K3s**: `/etc/rancher/k3s/config.yaml` com `write-kubeconfig-mode: "0600"`, `secrets-encryption: true` (secrets criptografados em repouso), `disable: [traefik, servicelb]` e `nodeport-addresses=127.0.0.0/8`. O instalador volta logo após `[INFO] systemd: Starting k3s`: isso é sucesso, não travou.
- **Não use** `kubectl -n kube-system wait --for=condition=Ready pod --all`: trava por causa do pod `Completed` do job `helm-install-*`. Use `kubectl get pods -A` ou `--field-selector=status.phase!=Succeeded`.
- **Teste de fora**, no seu computador: `Test-NetConnection <ip-da-vm> -Port 6443` (e 10250) no PowerShell, ou `nc -zv -w5 <ip-da-vm> 6443`. Tem que falhar/estourar o tempo.
- **Passo 3**: `git clone --depth 1`, fixe a tag com o laço `sed`, `apply -k` (dry-run antes), `kubectl -n rfp-park wait --for=condition=complete job/migrate --timeout=180s`. `CrashLoopBackOff` com `ERR_MODULE_NOT_FOUND` em `@rfp-park/shared` é bug de imagem (já corrigido; o CI agora faz smoke test antes de publicar): avise e use outra tag.
- **Segurança**: o Caddy da imagem web confia nos saltos de proxy de faixas privadas (`trusted_proxies static private_ranges`), então o IP real chega ao rate limit da API. Por isso a `:8080` / NodePort **nunca** pode ser pública.

## Atualizar para uma nova tag (rolling update)

```bash
cd ~/rfp
git checkout -- showcase/deploy/k8s/kustomization.yaml && git pull --ff-only
TAG=sha-novo   # troque
for n in api worker web; do sed -i "/name: rfp-park-$n\$/,/newTag:/ s|newTag: .*|newTag: $TAG|" showcase/deploy/k8s/kustomization.yaml; done
sudo k3s kubectl apply -k showcase/deploy/k8s
for d in api web worker; do sudo k3s kubectl -n rfp-park rollout status deploy/$d --timeout=180s; done
```

Os pods antigos só saem depois que os novos ficam Ready: com uma imagem ruim o site segue no ar com os pods velhos. Desfazer: `rollout undo deploy/<nome>`.

## Disco

O `vm-disk` (só leitura, nunca apaga) mostra filesystems, `docker df`, imagens sem uso, tamanho dos logs, K3s, journald e as maiores pastas. Instale fixando um commit, revise antes:

```bash
curl -fsSLO https://raw.githubusercontent.com/newtonlomar/ready-for-production-nodejs/<sha>/showcase/deploy/scripts/vm-disk.sh
less vm-disk.sh
sudo install -m 755 vm-disk.sh /usr/local/bin/vm-disk
sudo watch -c -n 300 vm-disk
```

Imagens antigas de deploy acumulam (dezenas de GB): `docker image prune -a` remove só imagens que nenhum container usa; os logs `json-file` do Docker não têm limite por padrão (configure `max-size`/`max-file` no `daemon.json`); no K3s use `k3s crictl rmi --prune`.

## Regras

- **Nunca cole senhas, tokens, chaves, `k3s.yaml`, `node-token`** ou o Caddyfile completo de outros sites no mesmo host. Troque por `***`.
- Cada passo vem com "o que você deve ver" e "como desfazer".
- Outras cargas no mesmo host, se houver, não são tocadas.

## Comece agora: Passo 0 (só leitura)

Rode este bloco na VM e cole **toda** a saída na conversa (revise antes: tire IPs/domínios se quiser).

```bash
echo "### OS";       cat /etc/os-release | head -4; uname -srm
echo "### CPU/RAM";  nproc; free -h; swapon --show
echo "### DISK";     df -h / /var /var/lib 2>/dev/null
echo "### CGROUP";   stat -fc %T /sys/fs/cgroup   # cgroup2fs = v2 (bom)
echo "### DOCKER";   sudo docker version --format '{{.Server.Version}}' 2>&1; sudo docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
echo "### CADDY";    caddy version 2>&1; systemctl is-active caddy 2>&1; systemctl status caddy --no-pager 2>&1 | head -5; ls -la /etc/caddy 2>&1
echo "### LISTEN";   sudo ss -tlnp
echo "### FIREWALL"; (sudo ufw status verbose 2>&1 | head -20); (sudo nft list ruleset 2>&1 | head -40); (sudo iptables -S 2>&1 | head -30)
echo "### K3S?";     command -v k3s kubectl 2>&1; systemctl is-active k3s 2>&1
echo "### DNS";      dig +short A park.example.com; dig +short AAAA park.example.com; curl -4 -s https://ifconfig.me; echo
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
