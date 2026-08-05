import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { Attachment } from './attachments.js'
import { logForDebugging } from './debug.js'
import { getTranscriptPathForSession } from './sessionStorage.js'

/**
 * Per-session on-disk cache of SessionStart hook OUTPUT.
 *
 * The multica harness resumes per message, which spawns a fresh process each
 * turn and re-fires SessionStart — so the persona hook scripts (Ponytail /
 * Caveman / superpowers) physically re-execute every turn (~3-4s), even though
 * their output is session-constant. This caches the produced attachments next to
 * the session transcript so a resume reuses them instead of re-running the
 * scripts. Complements the prefix/dedup fix: that stopped the output from
 * re-injecting; this stops the scripts from re-running to produce it.
 *
 * In-memory won't do (each resume is a new process); the cache must survive
 * process exit, keyed by session id.
 */
function cachePath(sessionId: string): string {
  const transcript = getTranscriptPathForSession(sessionId)
  return transcript.replace(/\.jsonl$/, '') + '.sessionstart-hooks.json'
}

/**
 * Cached SessionStart hook output attachments for the session, or null when
 * there is no cache (genuine cold start / new session id). An empty array is a
 * valid cache (the session ran hooks that produced no output) and is distinct
 * from null.
 */
export function readCachedSessionStartHookOutput(
  sessionId: string,
): Attachment[] | null {
  try {
    const p = cachePath(sessionId)
    if (!existsSync(p)) return null
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as unknown
    return Array.isArray(parsed) ? (parsed as Attachment[]) : null
  } catch (e) {
    logForDebugging(
      `SessionStart hook cache read failed: ${String(e)}`,
      { level: 'warn' },
    )
    return null
  }
}

export function writeCachedSessionStartHookOutput(
  sessionId: string,
  attachments: Attachment[],
): void {
  try {
    const p = cachePath(sessionId)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, JSON.stringify(attachments))
  } catch (e) {
    logForDebugging(
      `SessionStart hook cache write failed: ${String(e)}`,
      { level: 'warn' },
    )
  }
}
