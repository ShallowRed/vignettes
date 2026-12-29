import { globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SERVER = `${ROOT}layers/studio/server/`

/** A refusal that a client tells apart by its code: `data.reason`, or `data.<field>` for the first field of `data`. */
export interface Refusal {
  status: number
  code: string
}

export interface Route {
  file: string
  /** The JSDoc comment of the handler, empty without one. */
  header: string
  refusals: Refusal[]
}

/** The modules of the refusals that several routes share, which their comments leave out: the access to a deck and the limits of a space. */
const COMMON = /\/utils\/(?:access|space-limits)\.ts$/

type Literal = string | number
/** What each parameter of a function receives at a call, when the call gives literals. */
type Bindings = Map<ts.Symbol, Literal[]>

/**
 * Reads in the code the refusals with a code that each route may answer, in its
 * handler and in the functions of the server it reaches. A method of a store
 * counts once the route calls a method of that name.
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

  function refusalsOf(call: ts.CallExpression, bindings: Bindings): Refusal[] {
    const [options] = call.arguments
    const unread = (what: string) => new Error(`${call.getSourceFile().fileName.slice(ROOT.length)}: ${what}: ${call.getText()}`)
    if (!options || !ts.isObjectLiteralExpression(options) || options.properties.some(ts.isSpreadAssignment))
      throw unread('write the status and the data of this createError in its object')
    const data = property(options, 'data')
    if (!data)
      return []
    const status = property(options, 'statusCode')
    const statuses = status && literals(status, bindings)
    const reason = property(data, 'reason')
    const [field] = ts.isObjectLiteralExpression(data) ? data.properties : []
    const codes = reason ? literals(reason, bindings) : field?.name && [`data.${field.name.getText()}`]
    if (!statuses || !codes)
      throw unread('give the status and the reason of this createError literal values, or a type that lists them')
    if (statuses.length > 1 && codes.length > 1)
      throw unread('write one createError per status, so that each code has its own')
    return statuses.flatMap(value => codes.map(code => ({ status: Number(value), code: String(code) })))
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
      if (ts.isCallExpression(node) && node.expression.getText() === 'createError' && !COMMON.test(node.getSourceFile().fileName)) {
        for (const refusal of refusalsOf(node, bindings))
          found.set(`${refusal.status} ${refusal.code}`, refusal)
      }
      if (ts.isIdentifier(node))
        follow(node, bindings)
      ts.forEachChild(node, child => visit(child, bindings))
    }

    visit(handler, new Map())
    return [...found.values()]
  }

  return files.map((file) => {
    const handler = program.getSourceFile(SERVER + file)!.statements.find(ts.isExportAssignment)!
    return { file, header: ts.getJSDocCommentsAndTags(handler).filter(ts.isJSDoc).map(comment => comment.getText()).join('\n'), refusals: refusalsFrom(handler) }
  })
}
