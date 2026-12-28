#!/usr/bin/env bash
# Deploy the WebRTC signaling service (API Gateway WebSocket + Lambda + DynamoDB).
# NOTE: the client does not use multiplayer yet — this is groundwork for a future iteration.
# Usage: AWS_PROFILE=myprofile AWS_REGION=us-east-1 npm run deploy:signaling
set -euo pipefail

STACK="${SIGNALING_STACK:-hamster-sim-signaling}"
REGION="${AWS_REGION:-$(aws configure get region || echo us-east-1)}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

echo "==> Deploying CloudFormation stack '$STACK' in $REGION"
aws cloudformation deploy \
  --region "$REGION" \
  --stack-name "$STACK" \
  --template-file "$ROOT/infra/signaling.yaml" \
  --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset

URL="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='SignalingUrl'].OutputValue" --output text)"

echo "==> Signaling endpoint: $URL"
echo "    Add to .env.local:  VITE_SIGNALING_URL=$URL"
echo "    Then open the game with ?room=<name> (once WebRTCTransport is implemented)."
