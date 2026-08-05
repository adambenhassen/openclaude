import { isEnvTruthy } from './envUtils.js'

/**
 * Client-side per-phase timing, gated by OPENCLAUDE_PROFILE. Locates where a
 * turn's wall-clock actually goes (hook execution, prompt assembly, attachment/
 * memory prefetch, …) — the server log can only see inference time, so a gap
 * between "hit enter" and the response showing is invisible there. Off by
 * default (zero cost); set OPENCLAUDE_PROFILE=1 to print one line per phase to
 * stderr.
 */
export function isProfilingEnabled(): boolean {
  return isEnvTruthy(process.env.OPENCLAUDE_PROFILE)
}

function emit(label: string, ms: number): void {
  process.stderr.write(`[profile] ${label}: ${ms.toFixed(1)}ms\n`)
}

/** Time an async phase. Passes the value through; logs only when enabled. */
export async function profileSpan<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (!isProfilingEnabled()) return fn()
  const start = performance.now()
  try {
    return await fn()
  } finally {
    emit(label, performance.now() - start)
  }
}

/** Time a synchronous phase. */
export function profileSpanSync<T>(label: string, fn: () => T): T {
  if (!isProfilingEnabled()) return fn()
  const start = performance.now()
  try {
    return fn()
  } finally {
    emit(label, performance.now() - start)
  }
}
