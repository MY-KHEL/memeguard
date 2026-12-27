#!/usr/bin/env node
/**
 * Closed-beta smoke against a running web instance.
 * Usage: node scripts/load-smoke.mjs [baseUrl] [concurrency] [seconds]
 */
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const concurrency = Number(process.argv[3] ?? 8);
const seconds = Number(process.argv[4] ?? 10);
const path = "/api/health";

const started = Date.now();
let ok = 0;
let fail = 0;
const latencies = [];

async function one() {
  const t0 = Date.now();
  try {
    const res = await fetch(`${base}${path}`, { cache: "no-store" });
    latencies.push(Date.now() - t0);
    if (res.ok) ok += 1;
    else fail += 1;
  } catch {
    fail += 1;
    latencies.push(Date.now() - t0);
  }
}

async function worker() {
  while (Date.now() - started < seconds * 1000) {
    await one();
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
latencies.sort((a, b) => a - b);
const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
console.log(
  JSON.stringify(
    { base, path, concurrency, seconds, ok, fail, p50_ms: p50, p95_ms: p95, total: ok + fail },
    null,
    2,
  ),
);
process.exit(fail > ok ? 1 : 0);
