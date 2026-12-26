import type { Output } from './output.ts'
import type { KeyringLoader } from './storage.ts'

export interface OptionUsage {
  type: 'boolean' | 'string'
  /** The name of the value in the help, for a string option. */
  value?: string
  description: string
}

export interface CommandUsage {
  /** The line of the command in the list of `vignettes --help`, short enough to stay on one line of 80 columns. */
  brief: string
  /** The full sentence, in `vignettes <command> --help`. */
  summary: string
  /** The operands after the command, in the help; `required` gives the fewest the command takes, `list` names fixed positional operands in order, and `text` the one a person writes freely, which may start with a dash. */
  operands?: { name: string, required: number, multiple: boolean, list?: readonly string[], text?: string }
  options: Record<string, OptionUsage>
}

/** The options every command accepts, and the command line without a command. */
export const COMMON_OPTIONS = {
  json: { type: 'boolean', description: 'Write one JSON document on the standard output.' },
  help: { type: 'boolean', description: 'Show the help.' },
  version: { type: 'boolean', description: 'Show the version of the command line.' },
} as const satisfies Record<string, OptionUsage>

const INSTANCE_OPTION = {
  type: 'string',
  value: 'origin or name',
  description: 'The origin of the instance, or the name login registered it under; without it, VIGNETTES_INSTANCE, then the default instance.',
} as const satisfies OptionUsage

/** The options of a command that works in a space of an instance, which `openSpace` reads. */
const SPACE_OPTIONS = {
  instance: INSTANCE_OPTION,
  space: {
    type: 'string',
    value: 'name',
    description: 'The space of the instance, by the name its address holds; needed when the account of the token has several spaces.',
  },
} as const satisfies Record<string, OptionUsage>

export const COMMANDS = {
  'check': {
    brief: 'Check deck files for problems, without writing.',
    summary: 'Check decks, as .md files or archives (.zip), for the problems the studio reports, without writing a file.',
    operands: { name: 'file', required: 1, multiple: true },
    options: {},
  },
  'login': {
    brief: 'Sign in to an instance with a personal token.',
    summary: 'Sign in to an instance with a personal token: check the token, keep it on this machine and register the instance.',
    options: {
      'instance': INSTANCE_OPTION,
      'name': { type: 'string', value: 'name', description: 'The name to register the instance under, for --instance and VIGNETTES_INSTANCE; its host by default.' },
      'token-stdin': { type: 'boolean', description: 'Read the token from the standard input, without a question.' },
    },
  },
  'logout': {
    brief: 'Revoke and erase the token of an instance.',
    summary: 'Revoke the token kept for an instance, then erase it from this machine.',
    options: {
      instance: INSTANCE_OPTION,
      local: { type: 'boolean', description: 'Remove the instance and its token from this machine without contacting the instance: the token stays valid until you revoke it in the studio.' },
    },
  },
  'whoami': {
    brief: 'Show the instance, account, spaces and token in use.',
    summary: 'Show the instance, the account, its spaces and the token the command line uses.',
    options: { instance: INSTANCE_OPTION },
  },
  'list': {
    brief: 'List the decks you see in the catalog.',
    summary: 'List the decks the account of the token sees in the catalog of the space.',
    options: SPACE_OPTIONS,
  },
  'folders': {
    brief: 'List the folders you see, and the default one.',
    summary: 'List the folders the account of the token sees in the space, and the default folder on this machine.',
    options: SPACE_OPTIONS,
  },
  'create-folder': {
    brief: 'Create a folder in the space.',
    summary: 'Create a folder in the space, with an account of a global role and a token of the scope write.',
    operands: { name: 'path', required: 1, multiple: false },
    options: {
      title: { type: 'string', value: 'title', description: 'The title of the folder; the last segment of its path by default.' },
      ...SPACE_OPTIONS,
    },
  },
  'default-folder': {
    brief: 'Show, set or remove the default folder of push.',
    summary: 'Show, set or remove the default folder of the space on this machine, where push creates a deck that names no folder.',
    operands: { name: 'path', required: 0, multiple: false },
    options: {
      clear: { type: 'boolean', description: 'Remove the default folder of the space on this machine.' },
      ...SPACE_OPTIONS,
    },
  },
  'push': {
    brief: 'Check, send and publish decks.',
    summary: 'Check decks, as .md files or archives (.zip), then send them with their local images to an instance and publish them.',
    operands: { name: 'file', required: 1, multiple: true },
    options: {
      'slug': { type: 'string', value: 'slug', description: 'The slug of the deck of a single file; the name of the file without .md, or the slug of an archive, by default.' },
      'folder': { type: 'string', value: 'folder', description: 'The folder of a deck the command creates; the project key of the front matter, then the default folder of the space, by default.' },
      'dry-run': { type: 'boolean', description: 'Read the instance and show what the command would write, without writing.' },
      'force': { type: 'boolean', description: 'Publish over a draft this command did not send, after a copy of that draft beside the file.' },
      ...SPACE_OPTIONS,
    },
  },
  'pull': {
    brief: 'Write decks to local .md files.',
    summary: 'Write the published version of decks, or their draft, to <slug>.md files, with their uploaded images in media/.',
    operands: { name: 'slug', required: 1, multiple: true },
    options: {
      draft: { type: 'boolean', description: 'Read the draft, the text of an open editor session included; the published version by default.' },
      out: { type: 'string', value: 'folder', description: 'The folder of the files; the current folder by default.' },
      force: { type: 'boolean', description: 'Replace a local file that holds another text, after a copy of it beside itself.' },
      ...SPACE_OPTIONS,
    },
  },
  'freeze': {
    brief: 'Freeze a deck on its published bundle.',
    summary: 'Freeze a deck on its published bundle, which its alias then serves, with an account of a global role and a token of the scope write.',
    operands: { name: 'slug', required: 1, multiple: false },
    options: {
      bundle: { type: 'string', value: 'name', description: 'The bundle to serve; the bundle of the deck, then its alias, then its slug, the first that holds its page, by default.' },
      archive: { type: 'boolean', description: 'Archive the deck: frozen, and out of the public catalog.' },
      ...SPACE_OPTIONS,
    },
  },
  'set': {
    brief: 'Set the folder, alias, family and more of decks.',
    summary: 'Set the folder, the alias, the family, the variant label or the replacement of decks, with an account of a global role and a token of the scope write.',
    operands: { name: 'slug', required: 1, multiple: true },
    options: {
      'folder': { type: 'string', value: 'path', description: 'Move the decks to this folder or subfolder.' },
      'no-folder': { type: 'boolean', description: 'Take the decks out of their folder.' },
      'alias': { type: 'string', value: 'slug', description: 'Set the stable address (/p/<alias>) of the deck.' },
      'no-alias': { type: 'boolean', description: 'Remove the stable address of the decks.' },
      'family': { type: 'string', value: 'name', description: 'Put the decks in this family, whose decks share a card in their folder.' },
      'no-family': { type: 'boolean', description: 'Take the decks out of their family.' },
      'variant': { type: 'string', value: 'label', description: 'The label of the decks among the variants of their family: FR, EN, Video.' },
      'no-variant': { type: 'boolean', description: 'Remove the variant label of the decks.' },
      'replaced-by': { type: 'string', value: 'slug', description: 'The slug of the deck that replaces these decks.' },
      'no-replaced-by': { type: 'boolean', description: 'Remove the deck that replaces these decks.' },
      'dry-run': { type: 'boolean', description: 'Run the checks of the instance and show the settings each deck would have, without writing.' },
      ...SPACE_OPTIONS,
    },
  },
  'unfreeze': {
    brief: 'Unfreeze a frozen or archived deck.',
    summary: 'Unfreeze a frozen or archived deck, which its editors may edit again, with an account of a global role and a token of the scope write.',
    operands: { name: 'slug', required: 1, multiple: false },
    options: SPACE_OPTIONS,
  },
  'comments': {
    brief: 'List the comments of a published deck.',
    summary: 'List the comments of a published deck, grouped by slide and frame.',
    operands: { name: 'slug', required: 1, multiple: false },
    options: {
      status: { type: 'string', value: 'open|resolved|all', description: 'Filter threads by status; open by default.' },
      ...SPACE_OPTIONS,
    },
  },
  'comments reply': {
    brief: 'Reply to a comment thread.',
    summary: 'Post a reply to a comment thread on a published deck, with a token of the scope write.',
    operands: { name: 'slug', required: 3, multiple: false, list: ['slug', 'id', 'message'], text: 'message' },
    options: SPACE_OPTIONS,
  },
  'comments resolve': {
    brief: 'Resolve or reopen a comment thread.',
    summary: 'Resolve or reopen a comment thread on a published deck, optionally posting a reply first, with a token of the scope write.',
    operands: { name: 'slug', required: 2, multiple: false, list: ['slug', 'id'] },
    options: {
      reply: { type: 'string', value: 'message', description: 'Post this reply before changing the thread status.' },
      reopen: { type: 'boolean', description: 'Reopen a resolved thread.' },
      ...SPACE_OPTIONS,
    },
  },
} as const satisfies Record<string, CommandUsage>

export type CommandName = keyof typeof COMMANDS

export function isCommandName(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name)
}

/** The environment variables a command reads, passed by the entry point. */
export interface CliEnvironment {
  instance?: string
  token?: string
  configHome?: string
  ci: boolean
}

export interface CommandInput {
  operands: string[]
  options: Record<string, string | boolean | undefined>
  environment: CliEnvironment
  /** False with `--json`, without a terminal on the standard input, or with `CI` set: the command asks no question. */
  interactive: boolean
  output: Output
  /** The `fetch` of Node, the keyring and the standard input, replaced by the tests. */
  fetch?: typeof fetch
  keyring?: KeyringLoader
  stdin?: NodeJS.ReadableStream
}

export type CommandRun = (input: CommandInput) => Promise<void>

/** The widest a line of the help gets, on a wide terminal too: a longer line reads badly. */
const HELP_WIDTH = { fallback: 80, max: 100 }

/** A text cut between words into lines of `width` characters at most; a longer word keeps its own line. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines.at(-1)
    if (last !== undefined && last.length + 1 + word.length <= width)
      lines[lines.length - 1] = `${last} ${word}`
    else
      lines.push(word)
  }
  return lines
}

/** Two columns, where the lines of a long text stay aligned under its first one. */
function columnLines(rows: (readonly [string, string])[], width: number): string[] {
  const first = Math.max(...rows.map(([term]) => term.length))
  const indent = ' '.repeat(first + 4)
  return rows.flatMap(([term, text]) => wrap(text, Math.max(width - indent.length, 24))
    .map((line, index) => index === 0 ? `  ${term.padEnd(first)}  ${line}` : `${indent}${line}`))
}

function optionLines(options: Record<string, OptionUsage>, width: number): string[] {
  return columnLines(Object.entries(options).map(([name, option]) => [`--${name}${option.value ? ` <${option.value}>` : ''}`, option.description] as const), width)
}

/** The width of the help: that of the terminal, or 80 columns without one. */
const helpWidth = (columns: number | undefined) => Math.min(columns || HELP_WIDTH.fallback, HELP_WIDTH.max)

function operandText(operands: CommandUsage['operands']): string {
  if (!operands)
    return ''
  if (operands.list)
    return ` ${operands.list.map(name => `<${name}>`).join(' ')}`
  const name = `<${operands.name}${operands.multiple ? '…' : ''}>`
  return ` ${operands.required > 0 ? name : `[${name}]`}`
}

export function commandHelp(name: CommandName, columns?: number): string {
  const command: CommandUsage = COMMANDS[name]
  const width = helpWidth(columns)
  const options = { ...command.options, ...COMMON_OPTIONS }
  return [
    `Usage: vignettes ${name}${operandText(command.operands)} [options]`,
    '',
    ...wrap(command.summary, width),
    '',
    'Options:',
    ...optionLines(options, width),
    '',
  ].join('\n')
}

export function mainHelp(columns?: number): string {
  const width = helpWidth(columns)
  return [
    'Usage: vignettes <command> [options]',
    '',
    'Commands:',
    ...columnLines(Object.entries(COMMANDS).map(([name, command]) => [name, command.brief] as const), width),
    '',
    'Options:',
    ...optionLines(COMMON_OPTIONS, width),
    '',
    'Run vignettes <command> --help for the options of a command.',
    '',
  ].join('\n')
}
