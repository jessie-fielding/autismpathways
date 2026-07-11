#!/bin/bash
# Sets ANTHROPIC_API_KEY on the autism-pathways-api Lambda WITHOUT losing the
# existing env vars (Twilio, Google Maps). Your key is read hidden — it is never
# printed or stored in a file.
#
# Prereqs: an Anthropic account with a little credit (console.anthropic.com →
# Billing → add ~$5) and an API key (console.anthropic.com → API Keys → Create).
#
# Run:  bash scripts/set-anthropic-key.sh
set -e
REGION=us-east-2
FN=autism-pathways-api
URL="https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws"

printf "Paste your Anthropic API key (starts with sk-ant-), then press Enter:\n"
read -s KEY
printf "\n"
if [ -z "$KEY" ]; then echo "No key entered — aborting."; exit 1; fi

echo "Reading current environment…"
CUR=$(aws lambda get-function-configuration --function-name "$FN" --region "$REGION" --query 'Environment.Variables' --output json)

NEW=$(KEY="$KEY" CUR="$CUR" python3 -c 'import os,json; d=json.loads(os.environ["CUR"]); d["ANTHROPIC_API_KEY"]=os.environ["KEY"]; print(json.dumps({"Variables":d}))')

echo "Setting the key…"
aws lambda update-function-configuration --function-name "$FN" --region "$REGION" --environment "$NEW" >/dev/null
aws lambda wait function-updated --function-name "$FN" --region "$REGION"

echo "✅ Key set. Testing the translator…"
echo ""
curl -s -X POST "$URL/api/provider-translator/analyze" \
  -H "Content-Type: application/json" \
  -d '{"text":"Hypotonia with decreased proprioceptive processing and sensory modulation difficulties affecting ADLs.","mode":"translate"}' \
  --max-time 45
echo ""
echo ""
echo "If you see a plain-English translation above, it works. 🎉"
