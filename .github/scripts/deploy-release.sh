#!/usr/bin/env bash
set -euo pipefail
trap 'status=$?; echo "Déploiement interrompu à la ligne $LINENO (code $status) : $BASH_COMMAND" >&2' ERR

root=$1
release=$2
image=$3
health_url=$4

[[ $root =~ ^/[a-zA-Z0-9._/-]+$ && ! $root =~ (^|/)\.\.(/|$) ]]
[[ ${release%/*} == "$root/releases" && ${release##*/} =~ ^[0-9a-f]{40}-[0-9]+-[0-9]+$ ]]
[[ $image =~ ^ghcr\.io/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$ ]]
[[ $health_url == https://* ]]
test -s "$release/dashboard/dist/index.html"
test -s "$release/widget/src/embed.js"
test -s "$release/docker-compose.prod.yml"

cd "$root"
exec 9>.deploy.lock
flock -x 9

compose() {
  local path=$1 tag=$2
  shift 2
  RELEASE_DIR="$path" BACKEND_IMAGE="$tag" docker compose --project-directory "$root" \
    -f "$path/docker-compose.prod.yml" "$@"
}

previous=
previous_image=
if [[ -L current ]]; then
  previous=$(readlink -f current)
  [[ $previous == "$root/releases/"* ]]
  previous_image=$(cat "$previous/.backend-image")
elif [[ -f docker-compose.prod.yml ]]; then
  old_container=$(docker compose --project-directory "$root" -f docker-compose.prod.yml ps -q backend)
  if [[ -n $old_container ]]; then
    previous=$root
    previous_image=$(docker inspect --format '{{.Config.Image}}' "$old_container")
  fi
fi

changed=false
cleanup() {
  local code=$?
  if [[ $code != 0 && $changed == true ]]; then
    if [[ -n $previous ]]; then
      compose "$previous" "$previous_image" up -d --wait --no-build || echo "Rétablissement incomplet" >&2
    else
      compose "$release" "$image" stop backend caddy relances backup || true
    fi
  fi
  docker logout ghcr.io >/dev/null 2>&1 || true
  exit "$code"
}
trap cleanup EXIT

# Compose accepts an env_file with missing values. Detect an unusable backup
# before migrations or replacement of the currently running services.
backup_env="$root/backend/.env.backup.prod"
[[ -r "$backup_env" ]] || { echo "Fichier de sauvegarde absent : $backup_env" >&2; exit 1; }
recipient=$(sed -nE 's/^[[:space:]]*BACKUP_AGE_RECIPIENT[[:space:]]*=[[:space:]]*([^[:space:]#]+).*/\1/p' "$backup_env" | tail -n 1)
[[ "$recipient" =~ ^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$ ]] || {
  echo "BACKUP_AGE_RECIPIENT absent ou invalide dans $backup_env" >&2
  exit 1
}

compose "$release" "$image" --profile maintenance config -q
compose "$release" "$image" build backup
compose "$release" "$image" pull backend caddy
compose "$release" "$image" run -T --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null
compose "$release" "$image" up -d --wait db
compose "$release" "$image" run -T --rm --no-deps migrations </dev/null

changed=true
compose "$release" "$image" up -d --wait --no-deps --no-build backend
curl -fsS --retry 4 --retry-delay 2 http://127.0.0.1:8000/health/db
compose "$release" "$image" up -d --wait --no-deps --no-build caddy relances
compose "$release" "$image" up -d --no-deps --no-build backup

# Une première sauvegarde peut dépasser le délai de démarrage du healthcheck.
# On attend explicitement qu'elle soit prête au lieu de laisser `compose --wait`
# déclencher un rollback prématuré de la version déjà saine.
backup_container=$(compose "$release" "$image" ps -q backup)
for _ in {1..60}; do
  backup_status=$(docker inspect --format '{{.State.Health.Status}}' "$backup_container" 2>/dev/null || true)
  [[ "$backup_status" == healthy ]] && break
  [[ "$backup_status" == unhealthy ]] && docker logs --tail 40 "$backup_container" >&2 || true
  sleep 5
done
[[ "$backup_status" == healthy ]]
curl -fsS --retry 10 --retry-delay 3 --retry-all-errors "${health_url%/}/health/db"

printf '%s\n' "$image" > "$release/.backend-image"
ln -s "$release" ".current-${release##*/}"
mv -Tf ".current-${release##*/}" current
echo "Version activée : $release"
