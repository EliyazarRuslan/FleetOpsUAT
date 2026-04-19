import { NextResponse } from 'next/server';

interface ProblemDetail {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  [key: string]: unknown;
}

export function problemResponse(problem: ProblemDetail): NextResponse {
  return NextResponse.json(
    {
      // Backwards compatible with existing { success, error } envelope
      success: false,
      error: problem.detail || problem.title,
      // RFC 9457 fields
      type: problem.type || 'about:blank',
      title: problem.title,
      status: problem.status,
      detail: problem.detail,
      instance: problem.instance,
    },
    {
      status: problem.status,
      headers: { 'Content-Type': 'application/problem+json' },
    },
  );
}

// Common problem factories
export const problems = {
  unauthorized: (detail?: string) =>
    problemResponse({
      type: '/errors/unauthorized',
      title: 'Authentication Required',
      status: 401,
      detail: detail || 'Valid authentication credentials are required',
    }),

  forbidden: (detail?: string) =>
    problemResponse({
      type: '/errors/forbidden',
      title: 'Insufficient Permissions',
      status: 403,
      detail: detail || 'You do not have permission to perform this action',
    }),

  notFound: (resource: string) =>
    problemResponse({
      type: '/errors/not-found',
      title: 'Resource Not Found',
      status: 404,
      detail: `${resource} was not found`,
    }),

  validation: (detail: string) =>
    problemResponse({
      type: '/errors/validation',
      title: 'Validation Error',
      status: 400,
      detail,
    }),

  conflict: (detail: string) =>
    problemResponse({
      type: '/errors/conflict',
      title: 'Resource Conflict',
      status: 409,
      detail,
    }),

  rateLimited: (retryAfter: number) => {
    const res = problemResponse({
      type: '/errors/rate-limited',
      title: 'Rate Limit Exceeded',
      status: 429,
      detail: 'Too many requests. Please try again later.',
    });
    res.headers.set('Retry-After', String(retryAfter));
    return res;
  },

  internal: (detail?: string) =>
    problemResponse({
      type: '/errors/internal',
      title: 'Internal Server Error',
      status: 500,
      detail: detail || 'An unexpected error occurred',
    }),
};
