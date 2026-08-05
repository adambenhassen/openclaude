import { expect, test } from 'bun:test'
import type { HookResultMessage, Message } from '../types/message.js'
import { dedupeSessionStartHookMessages } from './sessionStart.js'

// Minimal attachment-message builder — dedup only reads type/attachment fields.
function hookMsg(
  attachment: Record<string, unknown>,
): HookResultMessage & Message {
  return {
    type: 'attachment',
    uuid: `u-${Math.random()}`,
    timestamp: new Date().toISOString(),
    attachment,
  } as unknown as HookResultMessage & Message
}

const sessionStart = (content: string, source: 'startup' | 'resume') =>
  hookMsg({
    type: 'hook_success',
    hookEvent: 'SessionStart',
    hookName: `SessionStart:${source}`,
    content,
  })

test('drops SessionStart hook content already present, regardless of source', () => {
  const existing: Message[] = [sessionStart('PERSONA', 'startup')]
  // Resume re-fires with the same content but a different source suffix.
  const incoming: HookResultMessage[] = [sessionStart('PERSONA', 'resume')]
  expect(dedupeSessionStartHookMessages(existing, incoming)).toHaveLength(0)
})

test('keeps novel SessionStart content', () => {
  const existing: Message[] = [sessionStart('PERSONA', 'startup')]
  const incoming: HookResultMessage[] = [sessionStart('DIFFERENT', 'resume')]
  expect(dedupeSessionStartHookMessages(existing, incoming)).toHaveLength(1)
})

test('never dedups non-SessionStart messages', () => {
  const existing: Message[] = [
    hookMsg({
      type: 'hook_success',
      hookEvent: 'UserPromptSubmit',
      hookName: 'UserPromptSubmit',
      content: 'X',
    }),
  ]
  const incoming: HookResultMessage[] = [
    hookMsg({
      type: 'hook_success',
      hookEvent: 'UserPromptSubmit',
      hookName: 'UserPromptSubmit',
      content: 'X',
    }),
  ]
  expect(dedupeSessionStartHookMessages(existing, incoming)).toHaveLength(1)
})
