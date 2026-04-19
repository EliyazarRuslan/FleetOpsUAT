/**
 * k6 load test — Fleet search / listing endpoint
 *
 * Run:
 *   k6 run tests/load/fleet-search.js
 *   k6 run -e BASE_URL=https://staging.example.com -e TOKEN=xxx tests/load/fleet-search.js
 */
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    fleet_search: {
      executor: "ramping-arrival-rate",
      startRate: 2,
      timeUnit: "1s",
      preAllocatedVUs: 10,
      maxVUs: 40,
      stages: [
        { target: 2, duration: "1m" },
        { target: 8, duration: "2m" },
        { target: 15, duration: "3m" },
        { target: 3, duration: "1m" },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<800", "p(99)<1500"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
const TOKEN = __ENV.TOKEN || "";

const SEARCH_TERMS = ["SNU", "GBE", "SBA", "SMH", "YP"];

export default function () {
  const term = SEARCH_TERMS[Math.floor(Math.random() * SEARCH_TERMS.length)];
  const res = http.get(`${BASE_URL}/api/fleet?q=${term}`, {
    headers: { Cookie: `fleetops_token=${TOKEN}` },
    tags: { name: "GET /api/fleet?q=..." },
  });

  check(res, {
    "status is 200": (r) => r.status === 200,
    "returns array or object": (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.success === true || Array.isArray(body.data);
      } catch {
        return false;
      }
    },
    "response under 800ms": (r) => r.timings.duration < 800,
  });

  sleep(0.5);
}
