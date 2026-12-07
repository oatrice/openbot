#!/usr/bin/env bash
# ops-gateway deploy helper.
#
# Nothing here has run in GCP. Every command is printed first and the script
# refuses to act without --yes.
#
# Usage:
#   ./deploy.sh roles     # service account + custom role (no write permissions)
#   ./deploy.sh deploy    # build and deploy the service, writes OFF
#   ./deploy.sh grant     # allow only the VM service account to invoke it
#   ./deploy.sh smoke     # caller checks from a machine with metadata access
#   ./deploy.sh on|off    # toggle OPS_WRITE_ENABLED
#
# Requires: gcloud, an account that may create service accounts and Cloud Run
# services in the target project, and the Cloud Build API enabled for --source.

set -euo pipefail

PROJECT="${OPS_PROJECT:-openbot-prod-2026}"
REGION="${OPS_REGION:-asia-southeast1}"
ZONE="${OPS_ZONE:-asia-southeast1-b}"
INSTANCE="${OPS_INSTANCE:-openbot-vm}"
SERVICE="${OPS_SERVICE:-ops-gateway}"
SA_NAME="openbot-ops-gw"
SA="${SA_NAME}@${PROJECT}.iam.gserviceaccount.com"
ROLE="openbotOpsGateway"
VM_SA="openbot-vm@${PROJECT}.iam.gserviceaccount.com"

STEP="${1:-}"
CONFIRM="${2:-}"

if [[ "$STEP" == "" || "$CONFIRM" != "--yes" ]]; then
  echo "refusing to run: pass a step and --yes"
  echo "example: ./deploy.sh deploy --yes"
  exit 2
fi

run() {
  echo "+ $*"
  "$@"
}

case "$STEP" in
  roles)
    run gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT" \
      --display-name="OpenBot ops gateway"
    run gcloud iam roles create "$ROLE" --project="$PROJECT" \
      --title="OpenBot ops gateway" --stage=GA \
      --permissions=compute.instances.get,compute.instances.start,compute.instances.stop,compute.disks.createSnapshot,compute.snapshots.get,logging.logEntries.list
    run gcloud projects add-iam-policy-binding "$PROJECT" \
      --member="serviceAccount:$SA" --role="projects/$PROJECT/roles/$ROLE" --condition=None
    ;;
  deploy)
    run gcloud run deploy "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --source=. --no-allow-unauthenticated \
      --service-account="$SA" --max-instances=1 --concurrency=1 --timeout=300 \
      --set-env-vars="OPS_PROJECT=$PROJECT,OPS_ZONE=$ZONE,OPS_INSTANCE=$INSTANCE,OPS_WRITE_ENABLED=false"
    ;;
  grant)
    run gcloud run services add-iam-policy-binding "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --member="serviceAccount:$VM_SA" --role="roles/run.invoker"
    ;;
  smoke)
    URL="$(gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format='value(status.url)')"
    TOKEN="$(curl -sS -H 'Metadata-Flavor: Google' \
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=$URL")"
    run curl -sS "$URL/healthz"
    run curl -sS -X POST "$URL/v1/act" -H "Authorization: Bearer $TOKEN" \
      -H 'Content-Type: application/json' -d '{"action":"status"}'
    ;;
  on)
    run gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --set-env-vars="OPS_WRITE_ENABLED=true"
    ;;
  off)
    run gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --set-env-vars="OPS_WRITE_ENABLED=false"
    ;;
  *)
    echo "unknown step: $STEP"
    exit 2
    ;;
esac
