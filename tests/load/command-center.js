/**
 * k6 load test — Command Center dashboard API
 *
 * Run:
 *   k6 run tests/load/command-center.js
 *   k6 run -e BASE_URL=https://staging.example.com -e TOKEN=xxx tests/load/command-center.js
 */
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    dashboard_read: {
      executor: "ramping-arrival-rate",
      startRate: 2,
      timeUnit: "1s",
      preAllocatedVUs: 10,
      maxVUs: 50,
      stages: [
        { target: 2, duration: "1m" },
        { target: 10, duration: "3m" },
        { target: 20, duration: "3m" },
        { target: 5, duration: "1m" },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<700", "p(99)<1200"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:4010";
const TOKEN = __ENV.TOKEN || "";

export default function () {
  const res = http.get(`${BASE_URL}/api/command-center`, {
    headers: { Cookie: `fleetops_token=${TOKEN}` },
    tags: { name: "GET /api/command-center" },
  });

  check(res, {
    "status is 200": (r) => r.status === 200,
    "has data": (r) => {
      try {
        return JSON.parse(r.body).success === true;
      } catch {
        return false;
      }
    },
    "response under 700ms": (r) => r.timings.duration < 700,
  });

  sleep(0.5);
}
