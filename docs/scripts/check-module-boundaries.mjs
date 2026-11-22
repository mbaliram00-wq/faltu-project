#!/usr/bin/env node
/**
 * Guard the modular monolith's domain dependency direction at the source edge.
 * The manifest dependency check in check-workspace.mjs is necessary but not
 * sufficient: TS path aliases and relative imports can bypass package.json.
 *
 * No code is executed. All static imports, re-exports, type imports,
 * literal dynamic imports and literal require() calls are checked.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE_EXTENSIONS = /\.(?:[cm]?ts|tsx)$/;

function sourceFiles(folder) {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!['dist', 'node_modules', 'generated'].includes(entry.name)) {
        files.push(...sourceFiles(join(folder, entry.name)));
      }
    } else if (entry.isFile() && SOURCE_EXTENSIONS.test(entry.name)) {
      files.push(join(folder, entry.name));
    }
  }
  return files.sort();
}

function literalString(node) {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : null;
}

/** Return exact module references; comments and ordinary strings are ignored. */
export function importReferences(source, filename) {
  const file = ts.createSourceFile(
    filename, source, ts.ScriptTarget.Latest, true,
    filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const refs = [];
  const add = (value, node) => {
    if (typeof value === 'string') {
      refs.push({ specifier: value, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
    }
  };
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      add(literalString(node.moduleSpecifier), node);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(literalString(node.argument.literal), node);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(literalString(node.moduleReference.expression), node);
    } else if (ts.isCallExpression(node) && node.arguments.length === 1) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require') ||
          (ts.isPropertyAccessExpression(node.expression) &&
           ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'require' &&
           node.expression.name.text === 'resolve')) {
        add(literalString(node.arguments[0]), node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return refs;
}

/** True only when importing a DIFFERENT domain module. */
export function crossingDomainBoundary(specifier, owner, filename, modulesRoot) {
  if (specifier.startsWith('@faltu/modules/')) {
    const normalized = posix.normalize(specifier);
    const target = normalized.startsWith('@faltu/modules/')
      ? normalized.slice('@faltu/modules/'.length).split('/')[0]
      : null;
    return Boolean(target && target !== owner);
  }
  if (!specifier.startsWith('.')) return false;
  const targetPath = resolve(dirname(filename), specifier);
  const rel = relative(modulesRoot, targetPath);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || rel.startsWith(sep)) return false;
  const target = rel.split(sep)[0];
  return Boolean(target && target !== owner);
}

/** Pure read-only scan; root can be replaced by a disposable test fixture. */
export function scanDomainBoundaries(root) {
  const modulesRoot = join(root, 'packages', 'modules');
  const problems = [];
  const modules = readdirSync(modulesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .map((entry) => entry.name).sort();
  for (const owner of modules) {
    const src = join(modulesRoot, owner, 'src');
    let sources;
    try {
      sources = sourceFiles(src);
    } catch (error) {
      if (error?.code === 'ENOENT') continue; // package without TS source, checked by manifest gate
      throw error;
    }
    for (const filename of sources) {
      const content = readFileSync(filename, 'utf8');
      for (const ref of importReferences(content, filename)) {
        if (crossingDomainBoundary(ref.specifier, owner, filename, modulesRoot)) {
          problems.push({
            path: relative(root, filename).split(sep).join('/'),
            line: ref.line,
            owner,
            import: ref.specifier,
          });
        }
      }
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = scanDomainBoundaries(ROOT);
  if (problems.length) {
    for (const p of problems) {
      console.error(p.path + ':' + p.line + ' cross-domain import from ' + p.owner + ': ' + p.import);
    }
    console.error('Module boundary check failed (' + problems.length + ' cross-domain imports). Move wiring to apps/backend/monolith/src/server.ts and inject a typed interface.');
    process.exitCode = 1;
  } else {
    console.log('Module source boundaries intact: no cross-domain imports in packages/modules/*/src');
  }
}
