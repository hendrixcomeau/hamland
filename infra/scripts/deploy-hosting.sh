#!/usr/bin/env bash
# Build the game and publish it to S3 + CloudFront.
# Usage: AWS_PROFILE=myprofile AWS_REGION=us-east-1 npm run deploy:hosting
set -euo pipefail

STACK="${HOSTING_STACK:-hamster-sim-hosting}"
REGION="${AWS_REGION:-$(aws configure get region || echo us-east-1)}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

echo "==> Deploying CloudFormation stack '$STACK' in $REGION"
aws cloudformation deploy \
  --region "$REGION" \
  --stack-name "$STACK" \
  --template-file "$ROOT/infra/hosting.yaml" \
  --no-fail-on-empty-changeset

output() {
  aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
BUCKET="$(output BucketName)"
DIST_ID="$(output DistributionId)"
URL="$(output SiteUrl)"

echo "==> Building client"
(cd "$ROOT" && npm run build)

echo "==> Uploading to s3://$BUCKET"
# Hashed assets can be cached forever; index.html must always revalidate.
# Hashed build files never change, so cache them forever; everything else
# (robots.txt, sitemap.xml, og-image.jpg, favicon) for an hour.
aws s3 sync "$ROOT/dist" "s3://$BUCKET" --region "$REGION" --delete \
  --exclude "*" --include "assets/*" --cache-control "public,max-age=31536000,immutable"
aws s3 sync "$ROOT/dist" "s3://$BUCKET" --region "$REGION" \
  --exclude index.html --exclude "assets/*" --cache-control "public,max-age=3600"
aws s3 cp "$ROOT/dist/index.html" "s3://$BUCKET/index.html" --region "$REGION" \
  --cache-control "no-cache"

echo "==> Invalidating CloudFront cache"
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/index.html" >/dev/null

echo "==> Done: $URL"
