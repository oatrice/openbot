#!/bin/bash
set -u
out_dir=$1
persist_dir=$2
interval=${3:-30}
mkdir -p "$out_dir" "$persist_dir" 2>/dev/null || true
log="$persist_dir/watchdog-${CI_JOB_ID:-manual}.log"
copy="$out_dir/watchdog-file.log"

snapshot() {
  echo "=== $(date -u +%FT%TZ) ==="
  echo "-- memory"
  free -m 2>/dev/null || true
  for f in memory.current memory.max memory.peak memory.events; do
    [ -r "/sys/fs/cgroup/$f" ] && { echo "cgroup/$f:"; cat "/sys/fs/cgroup/$f" 2>/dev/null || true; }
  done
  for f in memory.pressure io.pressure cpu.pressure; do
    [ -r "/sys/fs/cgroup/$f" ] && echo "cgroup/$f: $(cat "/sys/fs/cgroup/$f" 2>/dev/null || true)"
  done
  for f in /proc/pressure/memory /proc/pressure/io /proc/pressure/cpu; do
    [ -r "$f" ] && echo "$f: $(cat "$f" 2>/dev/null || true)"
  done
  echo "-- disk"
  df -h / /tmp "$persist_dir" 2>/dev/null || true
  echo "-- load"
  cat /proc/loadavg 2>/dev/null || true
  echo "-- vmstat"
  vmstat 1 2 2>/dev/null | tail -n 1 || true
  echo "-- top rss"
  ps -eo pid,stat,wchan:20,rss,comm --sort=-rss 2>/dev/null | head -n 11 || true
  echo "-- states of build processes"
  ps -eo stat,comm 2>/dev/null | awk '$2 ~ /clang|java|cmake|ninja|node|gradle/ {print $1, $2}' | sort | uniq -c || true
}

while true; do
  block=$(snapshot 2>&1)
  printf '%s\n' "$block" >> "$log" 2>/dev/null || true
  printf '%s\n' "$block" >> "$copy" 2>/dev/null || true
  sleep "$interval"
done
