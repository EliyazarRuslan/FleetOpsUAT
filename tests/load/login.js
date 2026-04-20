/**
 * k6 load test — Login endpoint
 *
 * Run:
 *   k6 run tests/load/login.js
 *   k6 run -e BASE_URL=https://staging.example.com tests/load/login.js
 */
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    login_burst: {
      executor: "ramping-arrival-rate",
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 5,
      maxVUs: 30,
      stages: [
        { target: 1, duration: "30s" },
        { target: 5, duration: "2m" },
        { target: 10, duration: "2m" },
        { target: 2, duration: "30s" },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<1000"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:4010";

export default function () {
  const payload = JSON.stringify({
    username: __ENV.TEST_USER || "loadtest",
    password: __ENV.TEST_PASS || "loadtest123",
  });

  const res = http.post(`${BASE_URL}/api/auth/login`, payload, {
    headers: { "Content-Type": "application/json" },
    tags: { name: "POST /api/auth/login" },
  });

  check(res, {
    "status is 200 or 401": (r) => r.status === 200 || r.status === 401,
    "responds within 1s": (r) => r.timings.duration < 1000,
  });

  sleep(1);
}
