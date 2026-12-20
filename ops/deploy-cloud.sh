#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

REPO_DIR="/home/deploy/spendguard-cloud-prototype"
COMPOSE_PROJECT="spendguard-cloud"
APP_CONTAINER="spendguard-cloud-app-1"
LOCK_FILE="/home/deploy/.spendguard-cloud-deploy.lock"
LOG_FILE="/home/deploy/spendguard-cloud-deploy-$(date -u +%Y%m%d-%H%M%S).log"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another SpendGuard deployment is already running; exiting."
  exit 0
fi

exec > >(tee -a "$LOG_FILE") 2>&1
echo "=== SpendGuard Cloud deployment: $(date -u --iso-8601=seconds) ==="

cd "$REPO_DIR"
test -d .git
test "$(git remote get-url origin)" = "git@github.com:petrik0982/spendguard-cloud-prototype.git"
test "$(git branch --show-current)" = "main"

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "ERROR: tracked working-tree changes detected; refusing deployment."
  exit 1
fi

git fetch --prune origin main
PREVIOUS="$(git rev-parse HEAD)"
TARGET="$(git rev-parse origin/main)"
EXPECTED_SHA="${SSH_ORIGINAL_COMMAND:-}"
if [[ ! "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "ERROR: deployment request must contain the exact tested commit SHA."
  exit 1
fi
if [[ "$TARGET" != "$EXPECTED_SHA" ]]; then
  echo "ERROR: origin/main moved; refusing to deploy a commit other than the tested SHA."
  echo "Expected: $EXPECTED_SHA; current origin/main: $TARGET"
  exit 1
fi

if [[ "$PREVIOUS" == "$TARGET" ]]; then
  echo "Checkout already matches tested commit ($TARGET); verifying/rebuilding the running application image."
fi

if ! git merge-base --is-ancestor "$PREVIOUS" "$TARGET"; then
  echo "ERROR: local main is not an ancestor of origin/main; refusing non-fast-forward deployment."
  exit 1
fi

git merge --ff-only "$TARGET"

wait_for_healthy() {
  local attempt status
  for attempt in $(seq 1 45); do
    status="$(docker inspect --format '{{.State.Health.Status}}' "$APP_CONTAINER" 2>/dev/null || true)"
    if [[ "$status" == "healthy" ]] && curl -fsS http://127.0.0.1:4088/healthz | grep -q '"ok":true'; then
      echo "Application is healthy at commit $(git rev-parse --short HEAD)."
      return 0
    fi
    echo "Waiting for app health ($attempt/45; status=${status:-missing})..."
    sleep 2
  done
  echo "ERROR: application did not become healthy."
  docker logs --tail 100 "$APP_CONTAINER" || true
  return 1
}

deploy_current() {
  docker compose -p "$COMPOSE_PROJECT" up -d --build --no-deps app
  wait_for_healthy
}

if deploy_current; then
  echo "DEPLOYMENT SUCCESS: $(git rev-parse HEAD)"
  exit 0
fi

echo "Deployment failed; rolling application code back to $PREVIOUS."
git reset --hard "$PREVIOUS"
if deploy_current; then
  echo "ROLLBACK SUCCESS: application restored to $PREVIOUS."
else
  echo "CRITICAL: automatic rollback did not restore a healthy application."
  docker logs --tail 150 "$APP_CONTAINER" || true
fi
exit 1
