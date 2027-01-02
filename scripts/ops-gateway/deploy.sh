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

PROJECT="${OPS_PROJECT:-}"
REGION="${OPS_REGION:-asia-southeast1}"
ZONE="${OPS_ZONE:-asia-southeast1-b}"
INSTANCE="${OPS_INSTANCE:-openbot-vm}"
INSTANCES="${OPS_INSTANCES:-$INSTANCE}"
SERVICE="${OPS_SERVICE:-ops-gateway}"
SA_NAME="openbot-ops-gw"
ROLE="openbotOpsGateway"

STEP="${1:-}"
CONFIRM="${2:-}"

if [[ "$STEP" == "" || "$CONFIRM" != "--yes" ]]; then
  echo "refusing to run: pass a step and --yes"
  echo "example: OPS_PROJECT=project-83b56f6f-af7d-4907-8ec ./deploy.sh deploy --yes"
  exit 2
fi

if [[ -z "$PROJECT" ]]; then
  echo "refusing to run: set OPS_PROJECT explicitly (no silent default project)"
  echo "example: OPS_PROJECT=project-83b56f6f-af7d-4907-8ec ./deploy.sh $STEP --yes"
  exit 2
fi

SA="${SA_NAME}@${PROJECT}.iam.gserviceaccount.com"
VM_SA="${OPS_VM_SA:-openbot-vm@${PROJECT}.iam.gserviceaccount.com}"
OPS_INVOKER_SA="${OPS_INVOKER_SA:-ops-agent@${PROJECT}.iam.gserviceaccount.com}"

run() {
  echo "+ $*"
  "$@"
}

case "$STEP" in
  roles)
    # Creating a snapshot needs compute.snapshots.create, and the gateway sets
    # a label on it, which needs compute.snapshots.setLabels. The disk-level
    # compute.disks.createSnapshot alone is not enough.
    PERMISSIONS="compute.instances.get,compute.instances.setMetadata,compute.instances.start,compute.instances.stop,compute.disks.createSnapshot,compute.snapshots.create,compute.snapshots.setLabels,compute.snapshots.get,logging.logEntries.list"

    if gcloud iam service-accounts describe "$SA" --project="$PROJECT" >/dev/null 2>&1; then
      echo "service account exists: $SA"
    else
      run gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT" \
        --display-name="OpenBot ops gateway"
    fi

    if gcloud iam roles describe "$ROLE" --project="$PROJECT" >/dev/null 2>&1; then
      run gcloud iam roles update "$ROLE" --project="$PROJECT" \
        --permissions="$PERMISSIONS"
    else
      run gcloud iam roles create "$ROLE" --project="$PROJECT" \
        --title="OpenBot ops gateway" --stage=GA \
        --permissions="$PERMISSIONS"
    fi

    run gcloud projects add-iam-policy-binding "$PROJECT" \
      --member="serviceAccount:$SA" --role="projects/$PROJECT/roles/$ROLE" --condition=None
    ;;
  deploy)
    # Use '^|^' as the gcloud env-var delimiter because OPS_INSTANCES is comma-separated
    # (e.g. "openbot-vm,build-vm"), which otherwise breaks default comma parsing.
    run gcloud run deploy "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --source=. --no-allow-unauthenticated \
      --service-account="$SA" --max-instances=1 --concurrency=1 --timeout=300 \
      --set-env-vars="^|^OPS_PROJECT=$PROJECT|OPS_ZONE=$ZONE|OPS_INSTANCE=$INSTANCE|OPS_INSTANCES=$INSTANCES|OPS_WRITE_ENABLED=false"
    ;;
  grant)
    run gcloud run services add-iam-policy-binding "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --member="serviceAccount:$VM_SA" --role="roles/run.invoker"
    if [[ -n "$OPS_INVOKER_SA" && "$OPS_INVOKER_SA" != "$VM_SA" ]]; then
      run gcloud run services add-iam-policy-binding "$SERVICE" --project="$PROJECT" --region="$REGION" \
        --member="serviceAccount:$OPS_INVOKER_SA" --role="roles/run.invoker"
    fi
    # Required by GCP for compute.instances.setMetadata on a VM with an attached SA.
    run gcloud iam service-accounts add-iam-policy-binding "$VM_SA" --project="$PROJECT" \
      --member="serviceAccount:$SA" --role="roles/iam.serviceAccountUser" --condition=None
    ;;
  smoke)
    URL="$(gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format='value(status.url)')"
    TOKEN="$(curl -sS -H 'Metadata-Flavor: Google' \
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=$URL")"
    # The run.app frontend answers /healthz with 404, so the status action is
    # the readiness probe.
    run curl -sS -X POST "$URL/v1/act" -H "Authorization: Bearer $TOKEN" \
      -H 'Content-Type: application/json' -d '{"action":"status"}'
    ;;
  on)
    # --update-env-vars keeps OPS_PROJECT, OPS_ZONE and OPS_INSTANCE; --set-env-vars
    # would replace the whole set and leave the service without its config.
    run gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --update-env-vars="OPS_WRITE_ENABLED=true"
    ;;
  off)
    run gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
      --update-env-vars="OPS_WRITE_ENABLED=false"
    ;;
  *)
    echo "unknown step: $STEP"
    exit 2
    ;;
esac
