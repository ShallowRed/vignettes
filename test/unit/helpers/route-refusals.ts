import { globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DECK_LIMIT_REFUSAL } from '@vignettes/core/deck'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SERVER = `${ROOT}layers/studio/server/`

/** One answer that refuses a request: its status, and its `data.reason` or the first field of its `data`. */
export interface Refusal {
  status: number
  code?: string
}

export interface Route {
  file: string
  /** The JSDoc comment of the handler, empty without one. */
  header: string
  refusals: Refusal[]
}

/**
 * The routes that write to a deck they first find: the store that refuses a deck
 * past the limit of the space has none to add.
 */
const FINDS_ITS_DECK = [
  'api/admin/decks/[slug].patch.ts',
  'api/presentations/[slug]/publish.post.ts',
  'api/presentations/[slug]/snapshots/[id]/restore.post.ts',
  'api/presentations/[slug]/versions/[id]/restore.post.ts',
]

type Literal = string | number
/** What each parameter of a function receives at a call, when the call gives literals. */
type Bindings = Map<ts.Symbol, Literal[]>

/**
 * The refusals that docs/access.md describes for every route: the access to a
 * deck, a personal token, a session. The file helpers answer 404 to a path that
 * leaves its folder, as to a missing file. A 500 is a fault of the server.
 */
function isCommon(file: string, { status, code }: Refusal, call: ts.Node): boolean {
  return status === 500
    || call.getText().includes('roleRefusal(')
    || /\/utils\/(?:personal-token|request-path|deck-origin|deck-pass|access-pass|password)\.ts$/.test(file)
    || (file.endsWith('/utils/access.ts') && [401, 403, 404, 429].includes(status) && (!code || code === 'data.requiresPassword'))
}

/**
 * Reads in the code the refusals each route may answer: the `createError` of
 * its handler and those of the functions of the server it reaches, and the
 * `new Response` that refuses the upgrade of a socket. A method of a store counts
 * once the route calls a method of that name.
 */
export function readRoutes(): Route[] {
  const config = ts.getParsedCommandLineOfConfigFile(`${ROOT}.nuxt/tsconfig.server.json`, { noEmit: true }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic({ messageText }) {
      throw new Error(ts.flattenDiagnosticMessageText(messageText, '\n'))
    },
  })!
  const files = globSync('{api,routes}/**/*.ts', { cwd: SERVER }).sort()
  const program = ts.createProgram([...files.map(file => SERVER + file), ...config.fileNames.filter(file => file.endsWith('.d.ts'))], config.options)
  const checker = program.getTypeChecker()

  function symbolOf(node: ts.Identifier): ts.Symbol | undefined {
    const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  }

  function literalsOfType(type: ts.Type): Literal[] | undefined {
    const values = (type.isUnion() ? type.types : [type]).map(part => part.isStringLiteral() || part.isNumberLiteral() ? part.value : undefined)
    return values.every(value => value !== undefined) ? values : undefined
  }

  function literals(node: ts.Expression, bindings: Bindings): Literal[] | undefined {
    if (ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
      return literals(node.expression, bindings)
    if (ts.isConditionalExpression(node)) {
      const values = [literals(node.whenTrue, bindings), literals(node.whenFalse, bindings)]
      return values.every(value => value !== undefined) ? values.flat() : undefined
    }
    const bound = ts.isIdentifier(node) && bindings.get(symbolOf(node)!)
    return bound || literalsOfType(checker.getTypeAtLocation(node))
  }

  function property(object: ts.Expression | undefined, name: string): ts.Expression | undefined {
    if (!object || !ts.isObjectLiteralExpression(object))
      return undefined
    const found = object.properties.find(entry => entry.name?.getText() === name)
    return found && (ts.isPropertyAssignment(found) ? found.initializer : ts.isShorthandPropertyAssignment(found) ? found.name : undefined)
  }

  function misread(node: ts.Node, advice: string): Error {
    return new Error(`${node.getSourceFile().fileName.slice(ROOT.length)}: ${advice}: ${node.getText()}`)
  }

  function refusalsOf(call: ts.CallExpression, bindings: Bindings): Refusal[] {
    const [options] = call.arguments
    const unread = (what: string) => misread(call, `give ${what} of this createError literal values, or a type that lists them`)
    const status = property(options, 'statusCode')
    const statuses = (status ? literals(status, bindings) : undefined)
      ?? (!status && options ? checker.getTypeAtLocation(options).getProperty('statusCode') : undefined)
    const read = Array.isArray(statuses) ? statuses : statuses && literalsOfType(checker.getTypeOfSymbolAtLocation(statuses, call))
    if (!read)
      throw unread('the status')
    const data = property(options, 'data')
    let codes: (Literal | undefined)[] = [undefined]
    if (data) {
      const reason = property(data, 'reason')
      const [field] = ts.isObjectLiteralExpression(data) ? data.properties : []
      const named = reason ? literals(reason, bindings) : field?.name && [`data.${field.name.getText()}`]
      if (!named)
        throw unread('the reason')
      codes = named
    }
    return read.flatMap(value => codes.map(code => ({ status: Number(value), ...(code ? { code: String(code) } : {}) })))
  }

  /** The status of a `new Response`, 200 without one. */
  function refusalsOfResponse(response: ts.NewExpression, bindings: Bindings): Refusal[] {
    const options = response.arguments?.[1]
    const status = property(options, 'status')
    const statuses = status ? literals(status, bindings) : options ? undefined : [200]
    if (!statuses)
      throw misread(response, 'give the status of this Response literal values, or a type that lists them')
    return statuses.map(Number).filter(value => value >= 400).map(value => ({ status: value }))
  }

  function assertNoRefusal(call: ts.CallExpression, bindings: Bindings): void {
    const statuses = call.arguments[1] && literals(call.arguments[1], bindings)
    if (!statuses || statuses.some(value => Number(value) >= 400))
      throw misread(call, 'refuse a request with createError, which this test reads')
  }

  function refusalsFrom(handler: ts.Node): Refusal[] {
    const found = new Map<string, Refusal>()
    const seen = new Set<string>()
    const called = new Set<ts.Node>()
    const methods = new Map<ts.Node, (() => void)[]>()

    function follow(node: ts.Identifier, bindings: Bindings): void {
      if (ts.isFunctionDeclaration(node.parent) || (ts.isVariableDeclaration(node.parent) && node.parent.name === node))
        return
      const call = ts.isCallExpression(node.parent) && node.parent.expression === node ? node.parent : undefined
      for (const declaration of symbolOf(node)?.declarations ?? []) {
        if (!declaration.getSourceFile().fileName.startsWith(SERVER) || !(ts.isFunctionDeclaration(declaration) || ts.isVariableDeclaration(declaration)))
          continue
        const received: Bindings = new Map()
        if (call && ts.isFunctionDeclaration(declaration)) {
          declaration.parameters.forEach((parameter, index) => {
            const argument = call.arguments[index]
            const values = argument && literals(argument, bindings)
            if (values && ts.isIdentifier(parameter.name))
              received.set(symbolOf(parameter.name)!, values)
          })
        }
        const key = `${declaration.getSourceFile().fileName}:${declaration.pos}:${JSON.stringify([...received.values()])}`
        if (!seen.has(key)) {
          seen.add(key)
          visit(declaration, received)
        }
      }
    }

    function visit(node: ts.Node, bindings: Bindings): void {
      if (ts.isTypeNode(node))
        return
      if (ts.isPropertyAccessExpression(node)) {
        for (const declaration of checker.getSymbolAtLocation(node.name)?.declarations ?? []) {
          called.add(declaration)
          for (const run of methods.get(declaration)?.splice(0) ?? [])
            run()
        }
      }
      if ((ts.isMethodDeclaration(node) || (ts.isPropertyAssignment(node) && ts.isArrowFunction(node.initializer))) && !ts.isCallExpression(node.parent.parent)) {
        // The method itself, and the member of the port that it implements.
        const port = ts.isObjectLiteralExpression(node.parent) && checker.getContextualType(node.parent)?.getProperty(node.name.getText())
        const names = [node, ...(port && port.declarations) || []]
        if (!names.some(name => called.has(name))) {
          let ran = false
          const run = () => {
            if (!ran)
              ts.forEachChild(node, child => visit(child, bindings))
            ran = true
          }
          for (const name of names)
            methods.set(name, [...methods.get(name) ?? [], run])
          return
        }
      }
      const callee = (ts.isCallExpression(node) || ts.isNewExpression(node)) && ts.isIdentifier(node.expression) ? node.expression.text : undefined
      const read = ts.isCallExpression(node) && callee === 'createError'
        ? refusalsOf(node, bindings)
        : ts.isNewExpression(node) && callee === 'Response' ? refusalsOfResponse(node, bindings) : []
      for (const refusal of read) {
        if (!isCommon(node.getSourceFile().fileName, refusal, node))
          found.set(`${refusal.status} ${refusal.code ?? ''}`, refusal)
      }
      if (ts.isCallExpression(node) && callee === 'setResponseStatus')
        assertNoRefusal(node, bindings)
      if (ts.isIdentifier(node)) {
        if (node.text === 'assertMethod')
          found.set('405', { status: 405 })
        follow(node, bindings)
      }
      ts.forEachChild(node, child => visit(child, bindings))
    }

    visit(handler, new Map())
    return [...found.values()]
  }

  return files.map((file) => {
    const handler = program.getSourceFile(SERVER + file)!.statements.find(ts.isExportAssignment)!
    return { file, header: ts.getJSDocCommentsAndTags(handler).filter(ts.isJSDoc).map(comment => comment.getText()).join('\n'), refusals: refusalsFrom(handler).filter(({ code }) => code !== DECK_LIMIT_REFUSAL || !FINDS_ITS_DECK.includes(file)) }
  })
}
