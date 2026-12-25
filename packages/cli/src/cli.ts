#!/usr/bin/env node
import type { ParseArgsOptionsConfig } from 'node:util'
import type { CliEnvironment, CommandInput, CommandName, CommandRun, CommandUsage, OptionUsage } from './usage.ts'
import process from 'node:process'
import { parseArgs } from 'node:util'
import manifest from '../package.json' with { type: 'json' }
import { check } from './commands/check.ts'
import { comments, replyComment, resolveComment } from './commands/comments.ts'
import { createFolder } from './commands/create-folder.ts'
import { defaultFolder } from './commands/default-folder.ts'
import { folders } from './commands/folders.ts'
import { freeze, unfreeze } from './commands/freeze.ts'
import { list } from './commands/list.ts'
import { login } from './commands/login.ts'
import { logout } from './commands/logout.ts'
import { pull } from './commands/pull.ts'
import { push } from './commands/push.ts'
import { set } from './commands/set.ts'
import { whoami } from './commands/whoami.ts'
import { CliError } from './messages.ts'
import { createOutput, isInteractive, printText, terminalColumns } from './output.ts'
import { commandHelp, COMMANDS, COMMON_OPTIONS, isCommandName, mainHelp } from './usage.ts'

const RUNS: Record<CommandName, CommandRun> = {
  'check': check,
  'login': login,
  'logout': logout,
  'whoami': whoami,
  'list': list,
  'folders': folders,
  'create-folder': createFolder,
  'default-folder': defaultFolder,
  'push': push,
  'pull': pull,
  'freeze': freeze,
  'unfreeze': unfreeze,
  'set': set,
  'comments': comments,
  'comments reply': replyComment,
  'comments resolve': resolveComment,
}

const SUBCOMMANDS: Partial<Record<CommandName, readonly string[]>> = {
  comments: ['reply', 'resolve'],
}

function parseConfig(options: Record<string, OptionUsage>): ParseArgsOptionsConfig {
  return Object.fromEntries(Object.entries(options).map(([name, { type }]) => [name, { type }]))
}

/** The error of a strict reading, naming the option or the argument it refuses. */
function usageError(error: unknown, args: string[], options: ParseArgsOptionsConfig, text = ''): unknown {
  const code = (error as { code?: string }).code
  const { tokens } = parseArgs({ args, options, strict: false, allowPositionals: true, tokens: true })
  if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
    const token = tokens.find(token => token.kind === 'option' && !Object.hasOwn(options, token.name))
    return new CliError('unknown-option', token?.kind === 'option' ? token.rawName : '', text)
  }
  if (code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
    const token = tokens.find(token => token.kind === 'positional')
    return new CliError('unexpected-operand', token?.kind === 'positional' ? token.value : '')
  }
  if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
    for (const token of tokens) {
      const type = token.kind === 'option' ? options[token.name]?.type : undefined
      if (token.kind !== 'option' || !type)
        continue
      if (type === 'string' && (token.value === undefined || token.value.startsWith('-')))
        return new CliError('missing-option-value', token.rawName)
      if (type === 'boolean' && token.value !== undefined)
        return new CliError('unexpected-option-value', token.rawName)
    }
  }
  return error
}

/** The options written `--name value`, whose value the search of the command skips. */
const VALUED_OPTIONS = new Set(Object.values(COMMANDS as Record<string, CommandUsage>).flatMap(({ options }) =>
  Object.entries(options).filter(([, option]) => option.type === 'string').map(([name]) => `--${name}`)))

/** The index of the first argument that is neither an option nor the value of one, before `--`. */
function commandIndex(args: string[], start = 0): number {
  let value = false
  for (let index = start; index < args.length; index++) {
    const arg = args[index]!
    if (arg === '--')
      break
    if (!value && !arg.startsWith('-'))
      return index
    value = !value && VALUED_OPTIONS.has(arg)
  }
  return -1
}

function hasSubcommandTrigger(parent: CommandName, subKey: CommandName, rest: string[], subAt: number): boolean {
  const separator = rest.indexOf('--')
  const beforeSeparator = separator === -1 ? rest : rest.slice(0, separator)
  if (beforeSeparator.includes('--help'))
    return true
  if (commandIndex(rest, subAt + 1) !== -1)
    return true
  if (separator > subAt && separator < rest.length - 1)
    return true
  const parentOptions = COMMANDS[parent].options as Record<string, OptionUsage>
  const subOptions = COMMANDS[subKey].options as Record<string, OptionUsage>
  return beforeSeparator.some((arg) => {
    if (!arg.startsWith('--'))
      return false
    const flag = arg.slice(2).split('=')[0]!
    return Object.hasOwn(subOptions, flag) && !Object.hasOwn(parentOptions, flag)
  })
}

function resolveCommand(args: string[]): { command: CommandName | null, rest: string[], unknownName?: string } {
  const at = commandIndex(args)
  const name = at === -1 ? undefined : args[at]
  const top = name && !name.includes(' ') && isCommandName(name) ? name : null
  if (name && !top)
    return { command: null, rest: args, unknownName: name }
  if (!top)
    return { command: null, rest: args }
  const rest = args.toSpliced(at, 1)
  const subNames = SUBCOMMANDS[top]
  if (subNames) {
    const subAt = commandIndex(rest)
    const sub = subAt === -1 ? undefined : rest[subAt]
    if (sub && subNames.includes(sub)) {
      const subKey = `${top} ${sub}` as CommandName
      if (isCommandName(subKey) && hasSubcommandTrigger(top, subKey, rest, subAt))
        return { command: subKey, rest: rest.toSpliced(subAt, 1) }
    }
  }
  return { command: top, rest }
}

async function main(args: string[], environment: CliEnvironment): Promise<void> {
  const { command, rest, unknownName } = resolveCommand(args)
  const output = createOutput({ cli: manifest.version, json: args.includes('--json'), command })
  process.once('SIGINT', () => output.interrupt())
  try {
    if (unknownName)
      throw new CliError('unknown-command', unknownName)
    const usage: CommandUsage = command ? COMMANDS[command] : { brief: '', summary: '', options: {} }
    const options = parseConfig({ ...usage.options, ...COMMON_OPTIONS })
    let parsed
    try {
      parsed = parseArgs({ args: rest, options, strict: true, allowPositionals: Boolean(usage.operands) })
    }
    catch (error) {
      const refused = usageError(error, rest, options, usage.operands?.text)
      // Without a command, an argument comes after `--`.
      throw !command && refused instanceof CliError && refused.code === 'unexpected-operand' ? new CliError('missing-command') : refused
    }
    const { values, positionals } = parsed
    if (values.version)
      return printText(manifest.version)
    if (values.help) {
      const columns = terminalColumns()
      return printText(command ? commandHelp(command, columns) : mainHelp(columns))
    }
    if (!command)
      throw new CliError('missing-command')
    if (usage.operands && positionals.length < usage.operands.required) {
      const missingName = usage.operands.list?.[positionals.length] ?? usage.operands.name
      throw new CliError('missing-operand', missingName)
    }
    const maxOperands = usage.operands?.list ? usage.operands.list.length : 1
    if (usage.operands && !usage.operands.multiple && positionals.length > maxOperands)
      throw new CliError('unexpected-operand', positionals[maxOperands]!)
    await RUNS[command]({
      operands: positionals,
      // No option takes several values.
      options: values as CommandInput['options'],
      environment,
      interactive: isInteractive({ json: Boolean(values.json), stdinIsTTY: Boolean(process.stdin.isTTY), ci: environment.ci }),
      output,
    })
  }
  catch (error) {
    output.fail(error)
  }
}

const { env } = process
void main(process.argv.slice(2), {
  instance: env.VIGNETTES_INSTANCE,
  token: env.VIGNETTES_TOKEN,
  configHome: env.XDG_CONFIG_HOME,
  ci: Boolean(env.CI),
})
