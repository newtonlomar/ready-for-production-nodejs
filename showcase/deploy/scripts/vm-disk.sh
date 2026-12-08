#!/usr/bin/env bash
# vm-disk: read-only, human-readable disk report for a single VM running Docker and/or K3s.
# It never deletes anything: cleanup commands are only printed as suggestions.
#
#   sudo vm-disk                  # one report
#   sudo watch -c -n 300 vm-disk  # refresh every 5 minutes
#
# Install: sudo install -m 755 vm-disk.sh /usr/local/bin/vm-disk
set -uo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo (du and docker need root here)." >&2
  exit 1
fi

if [[ -t 1 || -n "${FORCE_COLOR:-}" ]]; then
  B=$'\e[1m' D=$'\e[2m' R=$'\e[31m' G=$'\e[32m' Y=$'\e[33m' C=$'\e[36m' N=$'\e[0m'
else
  B='' D='' R='' G='' Y='' C='' N=''
fi
TOP="${TOP:-12}"

title() { printf '\n%s%s▌ %s%s\n' "$B" "$C" "$1" "$N"; }
size_of() { du -sh -- "$1" 2>/dev/null | cut -f1; }
row() { printf '  %-34s %10s  %s\n' "$1" "$2" "${D}${3:-}${N}"; }

repeat() { # $1 = char, $2 = count
  local out='' i
  for ((i = 0; i < $2; i++)); do out+=$1; done
  printf '%s' "$out"
}

bar() { # $1 = percent used (0-100)
  local pct=$1 width=40 fill color=$G
  ((pct > 100)) && pct=100
  ((pct >= 70)) && color=$Y
  ((pct >= 85)) && color=$R
  fill=$((pct * width / 100))
  printf '%s%s%s%s%s %s%d%%%s' "$color" "$(repeat █ "$fill")" "$D" "$(repeat ░ $((width - fill)))" "$N" "$color$B" "$pct" "$N"
}

printf '%s%s disk report · %s%s\n' "$B" "$(hostname)" "$(date '+%Y-%m-%d %H:%M')" "$N"

title "Filesystems"
# Real disks only: skip pseudo filesystems, snaps and anything under 1 GiB; one line per device.
df -k --output=source,pcent,size,used,avail,target -x tmpfs -x devtmpfs -x efivarfs -x squashfs -x overlay 2>/dev/null |
  awk 'NR > 1 && $3 >= 1048576 && !seen[$1]++' |
  while read -r _source pct total used avail mount; do
    pct=${pct%\%}
    [[ $pct =~ ^[0-9]+$ ]] || continue
    printf '  %-12s ' "$mount"
    bar "$pct"
    printf '  %s used of %s, %s%s free%s\n' \
      "$(numfmt --to=iec --from-unit=1024 "$used")" "$(numfmt --to=iec --from-unit=1024 "$total")" \
      "$B" "$(numfmt --to=iec --from-unit=1024 "$avail")" "$N"
  done

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  title "Docker (docker system df)"
  docker system df | sed 's/^/  /'

  title "Docker images NOT used by any container (largest first, top $TOP)"
  used_ids=$(docker ps -aq | xargs -r docker inspect --format '{{.Image}}' | sort -u)
  unused=$(docker image ls --no-trunc --format '{{.ID}}|{{.Repository}}:{{.Tag}}|{{.CreatedSince}}|{{.Size}}' |
    grep -vF -f <(printf '%s\n' "${used_ids:-none}") || true)
  if [[ -z "$unused" ]]; then
    echo "  none 🎉"
  else
    printf '%s\n' "$unused" | awk -F'|' '{s=$4; sub(/B$/,"",s); print s "|" $0}' | sort -t'|' -k1,1 -h -r |
      head -n "$TOP" | awk -F'|' '{printf "  %-55s %10s  %s\n", substr($3,1,55), $5, $4}'
    printf '  %s%d unused image(s) in total%s\n' "$Y" "$(printf '%s\n' "$unused" | wc -l)" "$N"
  fi

  title "Container logs (json-file grows forever unless max-size is set)"
  docker ps -aq | while read -r id; do
    name=$(docker inspect --format '{{.Name}}' "$id" | sed 's#^/##')
    path=$(docker inspect --format '{{.LogPath}}' "$id")
    max=$(docker inspect --format '{{index .HostConfig.LogConfig.Config "max-size"}}' "$id")
    [[ -n "$path" && -f "$path" ]] || continue
    printf '%s|%s|%s\n' "$(du -k -- "$path" | cut -f1)" "$name" "${max:-unlimited}"
  done | sort -t'|' -k1,1 -n -r | head -n "$TOP" |
    awk -F'|' '{printf "  %-34s %10s  max-size: %s\n", $2, sprintf("%.1fM", $1/1024), $3}'
fi

if [[ -d /var/lib/rancher/k3s ]]; then
  title "K3s"
  row "images + containers" "$(size_of /var/lib/rancher/k3s/agent/containerd)" "/var/lib/rancher/k3s/agent/containerd"
  row "volumes (local-path)" "$(size_of /var/lib/rancher/k3s/storage)" "/var/lib/rancher/k3s/storage"
  row "pod logs" "$(size_of /var/log/pods)" "/var/log/pods (kubelet rotates at 10 MiB x 5)"
fi

title "System"
row "journald" "$(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMGT]' | head -1)" "journalctl --disk-usage"
row "/var/log" "$(size_of /var/log)"
row "apt cache" "$(size_of /var/cache/apt)"
row "snap" "$(size_of /var/lib/snapd)"

title "Biggest top-level folders on / (same filesystem)"
du -xh --max-depth=2 / 2>/dev/null | sort -h -r | awk 'NR>1' | head -n "$TOP" | awk '{printf "  %-44s %8s\n", $2, $1}'

title "Cleanup suggestions (NOT executed; review first)"
cat <<EOF
  ${D}# Docker build cache (safe: only slows the next build)${N}
  docker builder prune -f
  ${D}# images no container uses and older than 30 days (old deploy versions; re-pull them to roll back)${N}
  docker image prune -a -f --filter until=720h
  ${D}# cap container logs for new containers: /etc/docker/daemon.json${N}
  ${D}#   {"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3"}}  then restart docker${N}
  ${D}# K3s: images no pod uses${N}
  k3s crictl rmi --prune
EOF
