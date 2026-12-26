#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash ios/generate.sh
# Always use a fresh simulator and a fresh local database. Never reuse a running site.
if curl -s --max-time 2 http://127.0.0.1:8765/health/ >/dev/null; then
  echo "Port 8765 already occupied" >&2
  exit 1
fi
device=$(python3 - <<'PY'
import json, subprocess
def simlist(kind):
    return json.loads(subprocess.check_output(["xcrun", "simctl", "list", kind, "-j"]))[kind]
runtime = max((r for r in simlist("runtimes") if r["isAvailable"] and ".iOS-" in r["identifier"]),
              key=lambda r: tuple(map(int, r["version"].split("."))))
models = runtime.get("supportedDeviceTypes") or simlist("devicetypes")
phone = next(d for d in models if d["name"].startswith("iPhone ") and "SE" not in d["name"])
print(subprocess.check_output(["xcrun", "simctl", "create", "MediConnect Sandbox",
                               phone["identifier"], runtime["identifier"]], text=True).strip())
PY
)
python3 tests/mobile/server.py --simulator &
server=$!
cleanup() {
  kill "$server" 2>/dev/null || true
  xcrun simctl shutdown "$device" 2>/dev/null || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
for i in {1..90}; do
  kill -0 "$server" || exit 1
  if curl -fs http://127.0.0.1:8765/health/ >/dev/null; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:8765/health/
xcodebuild test -project ios/MediConnect.xcodeproj -scheme MediConnect \
  -configuration Debug -destination "platform=iOS Simulator,id=$device" \
  -parallel-testing-enabled NO
