#!/bin/bash
# Deploy a new OpenBot image to the production container on openbot-vm.
# Usage: deploy-oat3.sh <new-image-tag> <backup-suffix>
# Keeps a compose backup, waits for the control port, and verifies version, schema and health.
set -uo pipefail
COMPOSE=/opt/openbot-docker/compose.yaml
NEW_IMAGE="${1:?image required}"
SUFFIX="${2:?backup suffix required}"
BACKUP="$COMPOSE.bak-pre-${SUFFIX}"

OLD_IMAGE=$(sed -n 's/^    image: //p' "$COMPOSE" | head -1)
echo "old_image=$OLD_IMAGE"
echo "new_image=$NEW_IMAGE"
echo "compose_backup=$BACKUP"

docker image inspect "$NEW_IMAGE" --format 'new_image_id={{.Id}} size={{.Size}}' || { echo "IMAGE_MISSING"; exit 4; }
docker image inspect "$OLD_IMAGE" --format 'rollback_image_id={{.Id}}' || echo "ROLLBACK_IMAGE_MISSING"

sudo cp -n "$COMPOSE" "$BACKUP" || true
sudo sed -i "s#^    image: .*#    image: ${NEW_IMAGE}#" "$COMPOSE"
if ! grep -q "image: ${NEW_IMAGE}" "$COMPOSE"; then
  echo "SED_FAILED"
  exit 5
fi

cd /opt/openbot-docker || exit 6
docker compose up -d --force-recreate || echo "COMPOSE_UP_ERROR"

UP=0
for i in $(seq 1 40); do
  sleep 3
  if docker exec openbot python3 -c "import socket; s=socket.create_connection(('127.0.0.1',28417),3); s.close()" >/dev/null 2>&1; then
    echo "SERVICE_UP after $((i * 3))s"
    UP=1
    break
  fi
done

if [ "$UP" != "1" ]; then
  echo "SERVICE_DOWN"
  docker ps --format '{{.Names}} {{.Status}}' | grep openbot || true
  docker logs --tail 60 openbot 2>&1
  exit 7
fi

sleep 5
docker inspect openbot --format 'container={{.State.Status}} image={{.Config.Image}} started={{.State.StartedAt}} restarts={{.RestartCount}}'
docker exec openbot openbot version 2>&1 | tail -1
SCHEMA=$(docker exec openbot python3 -c "
import sqlite3
c=sqlite3.connect('/data/.config/OpenBot/openbot.db')
print(c.execute('select max(version) from schema_migrations').fetchone()[0])
" 2>/dev/null | tail -1)
echo "schema=$SCHEMA"
if [ "$SCHEMA" != "75" ]; then
  echo "SCHEMA_MISMATCH expected=75 got=$SCHEMA"
  exit 8
fi
docker exec openbot python3 -c "
import sqlite3
c=sqlite3.connect('/data/.config/OpenBot/openbot.db')
print('quick_check='+str(c.execute('pragma quick_check').fetchone()[0]))
print('agents='+str(c.execute('select count(*) from projection_agents').fetchone()[0]))
" 2>&1 | tail -3
docker ps --format '{{.Names}} {{.Status}}' | grep openbot || true
echo "DEPLOY_OK image=$NEW_IMAGE"
