// Test-only TypeScript loader using the repository's existing compiler.
// No emitted files and no runtime dependency changes.
import fs from 'node:fs';
import Module from 'node:module';
import ts from 'typescript';
Module._extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, { fileName: filename, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  } });
  module._compile(result.outputText, filename);
};
