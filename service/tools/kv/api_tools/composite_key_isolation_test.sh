#!/bin/bash
#
# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.

set -eu

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
E2E_SCRIPT="$SCRIPT_DIR/composite_key_e2e_test.sh"

if grep -q 'killall.*kv_service' "$E2E_SCRIPT"; then
  echo "FAIL: test script may terminate unrelated kv_service processes"
  exit 1
fi
if grep -q 'rm -rf.*\*_db' "$E2E_SCRIPT"; then
  echo "FAIL: test script may remove unrelated database directories"
  exit 1
fi

# shellcheck source=service/tools/kv/api_tools/composite_key_e2e_test.sh
source "$E2E_SCRIPT"

FIXTURE_DIR=$(mktemp -d "${TMPDIR:-/tmp}/composite-key-e2e-unit.XXXXXX")
cleanup_fixture() {
  stop_cluster
  if [ -n "${LISTENER_PID:-}" ] && kill -0 "$LISTENER_PID" 2>/dev/null; then
    kill "$LISTENER_PID"
    wait "$LISTENER_PID" 2>/dev/null || true
  fi
  rm -rf "$FIXTURE_DIR"
}
trap cleanup_fixture EXIT

cat > "$FIXTURE_DIR/fake_kv_service" <<'EOF'
#!/bin/bash
trap '' TERM
touch "started-$(basename "$3")"
exec sleep 60
EOF
chmod +x "$FIXTURE_DIR/fake_kv_service"

TEST_WORK_DIR="$FIXTURE_DIR/work"
SERVER_PATH="$FIXTURE_DIR/fake_kv_service"
SERVER_CONFIG="$FIXTURE_DIR/server.config"
CERT_DIR="$FIXTURE_DIR/certs"
STARTUP_WAIT_SECONDS=0.1
mkdir -p "$TEST_WORK_DIR" "$CERT_DIR" "$FIXTURE_DIR/unrelated_db"
# Refuse to interfere with a cluster already listening on a configured port.
python3 - "$FIXTURE_DIR/listener.port" <<'PY' &
import socket
import sys
import time

listener = socket.socket()
listener.bind(("127.0.0.1", 0))
listener.listen()
with open(sys.argv[1], "w", encoding="utf-8") as port_file:
    port_file.write(str(listener.getsockname()[1]))
time.sleep(30)
PY
LISTENER_PID=$!
for attempt in {1..50}; do
  [ -s "$FIXTURE_DIR/listener.port" ] && break
  sleep 0.1
done
BUSY_PORT=$(cat "$FIXTURE_DIR/listener.port")
printf '{"port":%s}\n' "$BUSY_PORT" > "$SERVER_CONFIG"
CONFIG="$FIXTURE_DIR/client.config"
printf '{}\n' > "$CONFIG"
if ensure_ports_available 2>/dev/null; then
  echo "FAIL: occupied configured port was accepted"
  exit 1
fi
printf '{}\n' > "$SERVER_CONFIG"

start_cluster
FIRST_PIDS="${PIDS[*]}"
test "${#PIDS[@]}" = 5
for pid in $FIRST_PIDS; do kill -0 "$pid"; done
for attempt in {1..50}; do
  [ -f "$TEST_WORK_DIR/started-cert_1.cert" ] && break
  sleep 0.1
done
test -f "$TEST_WORK_DIR/started-cert_1.cert"
touch "$TEST_WORK_DIR/persisted"

start_cluster
SECOND_PIDS="${PIDS[*]}"
test "$FIRST_PIDS" != "$SECOND_PIDS"
for pid in $FIRST_PIDS; do
  if kill -0 "$pid" 2>/dev/null; then
    echo "FAIL: restart left an old test process running"
    exit 1
  fi
done
for pid in $SECOND_PIDS; do kill -0 "$pid"; done
test -f "$TEST_WORK_DIR/persisted"

cleanup
test ! -e "$TEST_WORK_DIR"
test -d "$FIXTURE_DIR/unrelated_db"
kill -0 "$LISTENER_PID"
for pid in $SECOND_PIDS; do
  if kill -0 "$pid" 2>/dev/null; then
    echo "FAIL: teardown left a test process running"
    exit 1
  fi
done

echo PASS
