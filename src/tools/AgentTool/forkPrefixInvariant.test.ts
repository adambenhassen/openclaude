import { describe, expect, test } from 'bun:test'
import { isEnvTruthy } from '../../utils/envUtils.js'
import { getIsInteractive, setIsInteractive } from '../../bootstrap/state.js'
import { zodToJsonSchema } from '../../utils/zodToJsonSchema.js'
import { isDeferredTool } from '../ToolSearchTool/prompt.js'
import type { Tool } from '../../Tool.js'
import { AGENT_TOOL_NAME } from './constants.js'
import { inputSchema } from './AgentTool.js'
import { isForkSubagentBuildEnabled, isForkSubagentEnabled } from './forkSubagent.js'
import { getPrompt } from './prompt.js'

/**
 * Prefix-cache invariant guard.
 *
 * The Agent tool's description, input_schema, and ToolSearch deferral, plus the
 * system-prompt Agent sections, render into the server's cacheable prefix (tool
 * block sits before the conversation). Prefix caching (llama.cpp/ik_llama.cpp
 * KV reuse, Anthropic prefix hash) only reuses tokens up to the first differing
 * byte, so any prefix component that branches on per-session-VOLATILE runtime
 * state busts the whole prefix when that state flips.
 *
 * The bug this locks down: those components keyed off isForkSubagentEnabled(),
 * which folds in the runtime gates getIsNonInteractiveSession() and
 * isCoordinatorMode(). Those flip between an interactive render and a
 * background/non-interactive (or coordinator) render — flipping the fork
 * guidance text / schema shape / deferral and reprocessing ~18k tokens.
 *
 * The invariant: fork-gated prefix bytes must depend ONLY on the BUILD constant
 * isForkSubagentBuildEnabled(), never on the runtime session flags. Runtime
 * dispatch (forceAsync, effectiveType fallback) legitimately keeps the runtime
 * gate — that's behavior, not prefix bytes, and is out of scope here.
 *
 * Note: prompts.ts:367 (the `! <command>` hint) is intentionally gated on
 * getIsNonInteractiveSession() and is NOT covered here — it's session-TYPE
 * guidance, constant within a session, and shares no prefix with the tiny
 * background system prompt, so it never causes a per-turn bust. Different
 * property; do not over-apply the fix to it.
 *
 * Discriminating power lives in the FORK_SUBAGENT build: with the feature off,
 * both gates are always false and invariance holds trivially. Run this file
 * with --feature=FORK_SUBAGENT for the meaningful check (see CI matrix).
 */

// [interactive, coordinatorEnvSet] — the two runtime inputs isForkSubagentEnabled folds in.
const RUNTIME_COMBOS: ReadonlyArray<readonly [boolean, boolean]> = [
  [true, false],
  [true, true],
  [false, false],
  [false, true],
]

const COORD_ENV = 'CLAUDE_CODE_COORDINATOR_MODE'

// Toggle the real runtime session state, run fn, restore. Must run SEQUENTIALLY
// across combos — the state is process-global, not per-call.
function underRuntimeFlags<T>(
  interactive: boolean,
  coordinatorEnv: boolean,
  fn: () => T,
): T {
  const prevInteractive = getIsInteractive()
  const prevCoord = process.env[COORD_ENV]
  setIsInteractive(interactive)
  if (coordinatorEnv) process.env[COORD_ENV] = '1'
  else delete process.env[COORD_ENV]
  try {
    return fn()
  } finally {
    setIsInteractive(prevInteractive)
    if (prevCoord === undefined) delete process.env[COORD_ENV]
    else process.env[COORD_ENV] = prevCoord
  }
}

async function underRuntimeFlagsAsync<T>(
  interactive: boolean,
  coordinatorEnv: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  const prevInteractive = getIsInteractive()
  const prevCoord = process.env[COORD_ENV]
  setIsInteractive(interactive)
  if (coordinatorEnv) process.env[COORD_ENV] = '1'
  else delete process.env[COORD_ENV]
  try {
    return await fn()
  } finally {
    setIsInteractive(prevInteractive)
    if (prevCoord === undefined) delete process.env[COORD_ENV]
    else process.env[COORD_ENV] = prevCoord
  }
}

describe('fork-gated prefix components must not branch on runtime session state', () => {
  // Foundational: the build gate is the stable one; the runtime gate is the one
  // that flips. Documents WHY the prefix must read isForkSubagentBuildEnabled().
  test('build gate is invariant to runtime flags; runtime gate is not', () => {
    const buildVals = RUNTIME_COMBOS.map(([i, c]) =>
      underRuntimeFlags(i, c, () => isForkSubagentBuildEnabled()),
    )
    expect(new Set(buildVals).size).toBe(1)

    // When the feature is compiled in, the runtime gate DOES vary with session
    // type — exactly the flip the fix neutralizes for prefix bytes.
    if (isForkSubagentBuildEnabled()) {
      const interactive = underRuntimeFlags(true, false, () =>
        isForkSubagentEnabled(),
      )
      const nonInteractive = underRuntimeFlags(false, false, () =>
        isForkSubagentEnabled(),
      )
      expect(interactive).toBe(true)
      expect(nonInteractive).toBe(false)
    }
  })

  // #1 Agent tool description.
  test('#1 Agent tool description bytes are invariant across runtime flags', async () => {
    const outputs: string[] = []
    for (const [i, c] of RUNTIME_COMBOS) {
      outputs.push(
        await underRuntimeFlagsAsync(i, c, () =>
          getPrompt([], /* isCoordinator */ false),
        ),
      )
    }
    expect(new Set(outputs).size).toBe(1)
  })

  // #2 Agent tool input_schema shape (run_in_background presence).
  test('#2 Agent tool schema shape is determined by the build gate, not runtime flags', () => {
    const serialized = RUNTIME_COMBOS.map(([i, c]) =>
      underRuntimeFlags(i, c, () => JSON.stringify(zodToJsonSchema(inputSchema()))),
    )
    expect(new Set(serialized).size).toBe(1)

    // The run_in_background field is present iff neither the background-tasks
    // kill switch nor the fork BUILD gate strips it — no dependence on session type.
    const bgDisabled = isEnvTruthy(process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS)
    const props = (zodToJsonSchema(inputSchema()) as { properties?: Record<string, unknown> })
      .properties ?? {}
    expect('run_in_background' in props).toBe(!(bgDisabled || isForkSubagentBuildEnabled()))
  })

  // #3 ToolSearch deferral — whether the whole Agent schema is in the turn-1 prefix.
  test('#3 Agent tool deferral is invariant across runtime flags', () => {
    const agentTool = { name: AGENT_TOOL_NAME } as Tool
    const decisions = RUNTIME_COMBOS.map(([i, c]) =>
      underRuntimeFlags(i, c, () => isDeferredTool(agentTool)),
    )
    expect(new Set(decisions).size).toBe(1)
  })
})
