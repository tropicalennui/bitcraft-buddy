#!/usr/bin/env bash
# Runs the app for development, in a container that can only reach the sites it needs.
#
#   scripts/dev.sh setup            once: builds the containers and installs the packages
#   scripts/dev.sh start            builds the app and serves it. Run it again after changing code
#   scripts/dev.sh stop             before shutting down, or when you're finished
#   scripts/dev.sh status           what's running, and what the filter blocked
#   scripts/dev.sh run <command>    runs a command inside, such as: scripts/dev.sh run npm test
#   scripts/dev.sh remove           deletes the containers. Your code stays
#
# Your clone is shared with the container. To keep the code in a Podman volume instead, set CODE to its name for setup.
# KEYS names a volume with a deploy key, for pushing from inside.
set -euo pipefail
# Stops Git Bash on Windows from rewriting the paths inside the container.
export MSYS_NO_PATHCONV=1

DEV=bitcraft-buddy-dev FILTER=bitcraft-buddy-dev-filter
INSIDE=bitcraft-buddy-dev-inside OUTSIDE=bitcraft-buddy-dev-outside
SUBNET=10.89.79.0/24 FILTER_IP=10.89.79.2 DEV_IP=10.89.79.10 PORT=${PORT:-8420}
ALLOW=registry.npmjs.org:443,raw.githubusercontent.com:443,relay.bitcraftsync.app:443,relay.bitcraftsync.app:3000-3025
SAFE=(--cap-drop=all --security-opt=no-new-privileges --init)
LOG=/tmp/app.log # inside the container

stop_here() { printf '%s\n' "$*" >&2; exit 1; }
answers() { curl -fs -m 2 "$URL" >/dev/null; } # not -o /dev/null, which fails in Git Bash
port() { podman port $FILTER 2>/dev/null | sed -n 's/.*127\.0\.0\.1://p' | head -1; }

setup() {
  cd "$(dirname "$0")/.."
  [ -f .devcontainer/Containerfile ] || stop_here 'Run this from a clone of the project.'
  local here code=()
  here=$(pwd -W 2>/dev/null || pwd) # Windows wants C:/ and not /c/
  if [ -n "${CODE:-}" ]; then
    code=(-v "$CODE:/workspace")
  else
    code=(--userns=keep-id:uid=1000,gid=1000 --security-opt=label=disable -v "$here:/workspace")
    # These run on your own computer, so nothing in the container may change them.
    for own in .git .githooks scripts; do [ ! -e "$own" ] || code+=(-v "$here/$own:/workspace/$own:ro"); done
  fi
  if [ -n "${KEYS:-}" ]; then
    code+=(-v "$KEYS:/keys:ro")
    ALLOW=$ALLOW,github.com:22
  fi

  podman build -q -t "localhost/$DEV" .devcontainer >/dev/null
  podman build -q -t "localhost/$FILTER" tools/net-filter >/dev/null
  # The inside network has no route out. Only the filter is on both networks.
  # The app's port is opened on 127.0.0.1 only, so other devices can't reach it.
  podman network exists $INSIDE || podman network create --internal --disable-dns --subnet $SUBNET $INSIDE >/dev/null
  podman network exists $OUTSIDE || podman network create --disable-dns $OUTSIDE >/dev/null
  podman run -d --replace --name $FILTER "${SAFE[@]}" --read-only --memory=256m \
    --network $OUTSIDE --network $INSIDE:ip=$FILTER_IP -e ALLOW=$ALLOW \
    -p 127.0.0.1:$PORT:8420 -e APP=$DEV_IP:8420 "localhost/$FILTER" >/dev/null
  podman run -d --replace --name $DEV "${SAFE[@]}" --memory=6g --pids-limit=1024 \
    --network $INSIDE:ip=$DEV_IP --dns=none \
    -e HTTPS_PROXY=http://$FILTER_IP:3128 -e HTTP_PROXY=http://$FILTER_IP:3128 -e NODE_USE_ENV_PROXY=1 -e HOST=0.0.0.0 \
    "${code[@]}" "localhost/$DEV" >/dev/null
  podman exec -i $DEV npm ci
  echo 'Ready. Next: scripts/dev.sh start'
}

# A server that's still running would carry on with its old code. This asks it to stop, and waits until it has.
stop_server() {
  podman exec $DEV sh -c '
    for try in $(seq 50); do
      found=
      for p in /proc/[0-9]*; do
        if [ "$(tr "\0" " " <$p/cmdline)" = "node src/server/main.ts " ]; then found=1; kill ${p#/proc/}; fi
      done 2>/dev/null
      [ -n "$found" ] || exit 0
      sleep 0.1
    done
    exit 1' || stop_here "The old server didn't stop. Run this with stop, then start."
}

start() {
  podman container exists $DEV && podman container exists $FILTER || stop_here 'Run this first: scripts/dev.sh setup'
  podman start $FILTER $DEV >/dev/null
  URL=http://localhost:$(port)
  podman exec $DEV sh -c "npm run build >$LOG 2>&1 || { cat $LOG; exit 1; }" || stop_here "The app couldn't be built."
  stop_server
  podman exec -d $DEV sh -c "exec node src/server/main.ts >$LOG 2>&1" >/dev/null
  for _ in {1..20}; do if answers; then break; fi; sleep 0.5; done
  if ! answers; then
    podman exec $DEV tail -20 $LOG >&2
    stop_here "It started but isn't answering. Its latest messages are above."
  fi
  echo "Open $URL"
}

status() {
  podman ps -a --filter "name=^($DEV|$FILTER)\$" --format '{{.Names}}: {{.Status}}'
  URL=http://localhost:$(port)
  if [ -n "$(port)" ] && answers; then echo "The app is running at $URL"; else echo "The app isn't running."; fi
  podman logs --tail 20 $FILTER 2>&1 | grep BLOCKED || true
}

case "${1:-}" in
  setup | start | status) "$1" ;;
  stop) podman stop -t 5 $DEV $FILTER >/dev/null && echo 'Stopped.' ;;
  run) shift; exec podman exec -i $DEV "$@" ;;
  remove) podman rm -f -t 2 $DEV $FILTER >/dev/null && echo 'Removed. Your code is still here.' ;;
  *) sed -n '2,12s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
