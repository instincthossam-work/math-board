#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || { echo "Docker is required for the built-image smoke test." >&2; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "Use a clean checkout of the intended release commit." >&2; exit 1; }
sha="$(git rev-parse HEAD)"
image="mathboard-smoke:${sha:0:12}"
container=""
cleanup() { if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
echo "Building clean checkout at $sha"
git archive --format=tar HEAD | docker build --no-cache --label "org.opencontainers.image.revision=$sha" -t "$image" -
container="$(docker run --rm -d -p 127.0.0.1::80 "$image")"
port="$(docker port "$container" 80/tcp | head -n1)"
url="http://$port"
node - "$url" <<'NODE'
const url=process.argv[2];
(async()=>{for(let i=0;i<60;i++){try{const r=await fetch(url,{signal:AbortSignal.timeout(1000)});if(r.ok)return;}catch{}await new Promise(r=>setTimeout(r,500));}throw Error("Container did not become ready");})().catch(e=>{console.error(e);process.exitCode=1});
NODE
echo "Testing built image $image at $url"
MATHBOARD_BASE_URL="$url" npm run test:browser
MATHBOARD_BASE_URL="$url" npm run test:studio:browser
MATHBOARD_BASE_URL="$url" npm run test:responsive:browser
