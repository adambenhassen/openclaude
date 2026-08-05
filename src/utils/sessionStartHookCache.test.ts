import { afterEach, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'fs'
import type { Attachment } from './attachments.js'
import { getTranscriptPathForSession } from './sessionStorage.js'
import {
  readCachedSessionStartHookOutput,
  writeCachedSessionStartHookOutput,
} from './sessionStartHookCache.js'

const SESSION_ID = 'sshc-test-00000000-0000-0000-0000-000000000000'
const cacheFile =
  getTranscriptPathForSession(SESSION_ID).replace(/\.jsonl$/, '') +
  '.sessionstart-hooks.json'

afterEach(() => {
  rmSync(cacheFile, { force: true })
})

test('missing cache reads as null (genuine cold start)', () => {
  rmSync(cacheFile, { force: true })
  expect(readCachedSessionStartHookOutput(SESSION_ID)).toBeNull()
})

test('write then read round-trips the attachments', () => {
  const attachments: Attachment[] = [
    {
      type: 'hook_success',
      hookName: 'SessionStart',
      hookEvent: 'SessionStart',
      content: 'PONYTAIL MODE ACTIVE',
      stdout: 'PONYTAIL MODE ACTIVE',
      stderr: '',
      exitCode: 0,
      command: 'ponytail.sh',
      durationMs: 3200,
    } as unknown as Attachment,
  ]
  writeCachedSessionStartHookOutput(SESSION_ID, attachments)
  expect(existsSync(cacheFile)).toBe(true)
  expect(readCachedSessionStartHookOutput(SESSION_ID)).toEqual(attachments)
})

test('empty cache is distinct from null (session ran hooks, no output)', () => {
  writeCachedSessionStartHookOutput(SESSION_ID, [])
  expect(readCachedSessionStartHookOutput(SESSION_ID)).toEqual([])
})
