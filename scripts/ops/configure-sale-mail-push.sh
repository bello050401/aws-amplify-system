#!/usr/bin/env bash
# Run with the project administrator's gcloud session. No service-account key is created.
set -euo pipefail
project=augmented-tract-507505-a3
topic=bello-sale-mail-events
subscription=bello-sale-mail-events-push
account=bello-gmail-push
identity="$account@$project.iam.gserviceaccount.com"
endpoint=https://claude-inventory-management-system-5vbvc7.d4hkkg7dty2du.amplifyapp.com/api/sale-candidates/gmail-push
gc() { gcloud --project="$project" "$@"; }

# Refuse to repoint an existing subscription, including one using another audience.
subscriptions=$(gc pubsub subscriptions list --format='value(name)')
if grep -Fxq "projects/$project/subscriptions/$subscription" <<<"$subscriptions"; then
  expected=$(printf '%s\t%s\t%s\t%s' "projects/$project/topics/$topic" "$endpoint" "$identity" "$endpoint")
  actual=$(gc pubsub subscriptions describe "$subscription" --format='value(topic,pushConfig.pushEndpoint,pushConfig.oidcToken.serviceAccountEmail,pushConfig.oidcToken.audience)')
  if [[ "$actual" != "$expected" ]]; then
    echo "Existing subscription settings differ. Review before changing the delivery destination." >&2
    exit 1
  fi
fi

accounts=$(gc iam service-accounts list --format='value(email)')
if ! grep -Fxq "$identity" <<<"$accounts"; then
  gc iam service-accounts create "$account" --display-name='BELLO Gmail push delivery'
fi
topics=$(gc pubsub topics list --format='value(name)')
if ! grep -Fxq "projects/$project/topics/$topic" <<<"$topics"; then
  gc pubsub topics create "$topic"
fi
gc pubsub topics add-iam-policy-binding "$topic" \
  --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher >/dev/null
number=$(gc projects describe "$project" --format='value(projectNumber)')
[[ "$number" == 1020251657754 ]]
gc iam service-accounts add-iam-policy-binding "$identity" \
  --member="serviceAccount:service-$number@gcp-sa-pubsub.iam.gserviceaccount.com" \
  --role=roles/iam.serviceAccountTokenCreator >/dev/null
if ! grep -Fxq "projects/$project/subscriptions/$subscription" <<<"$subscriptions"; then
  gc pubsub subscriptions create "$subscription" --topic="$topic" --push-endpoint="$endpoint" \
    --push-auth-service-account="$identity" --push-auth-token-audience="$endpoint" \
    --ack-deadline=180 --min-retry-delay=30s --max-retry-delay=600s --expiration-period=never
fi
gc pubsub subscriptions describe "$subscription" --format='yaml(name,topic,pushConfig,retryPolicy)'
