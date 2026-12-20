import js from "@eslint/js";
import path from "node:path";
import tseslint from "typescript-eslint";

const NODE_BUILTINS = new Set([
  "assert",
  "assert/strict",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "dns/promises",
  "domain",
  "events",
  "fs",
  "fs/promises",
  "http",
  "http2",
  "https",
  "inspector",
  "inspector/promises",
  "module",
  "net",
  "os",
  "path",
  "path/posix",
  "path/win32",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "readline/promises",
  "repl",
  "sqlite",
  "stream",
  "stream/consumers",
  "stream/promises",
  "stream/web",
  "string_decoder",
  "sys",
  "test",
  "timers",
  "timers/promises",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "util/types",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);

const FORBIDDEN_DOMAIN_PACKAGES = ["react", "next", "drizzle-orm", "pg", "@electric-sql/pglite"];

function isForbiddenDomainImport(source) {
  if (source.startsWith("node:")) return `Node built-in "${source}"`;
  if (NODE_BUILTINS.has(source)) return `Node built-in "${source}"`;
  for (const pkg of FORBIDDEN_DOMAIN_PACKAGES) {
    if (source === pkg || source.startsWith(`${pkg}/`) || source.startsWith(`${pkg}-`)) {
      return `framework/DB package "${source}"`;
    }
  }
  return null;
}

const LAYER_ALLOWLIST = {
  domain: new Set(["domain"]),
  application: new Set(["domain", "application"]),
  infrastructure: new Set(["domain", "application", "infrastructure"]),
  app: new Set(["domain", "application", "infrastructure", "app"]),
};

const VALID_LAYERS = new Set(["domain", "application", "infrastructure", "app"]);

function extractSrcLayer(filename) {
  const normalized = filename.replace(/\\/g, "/");
  const marker = "/src/";
  const idx = normalized.lastIndexOf(marker);
  if (idx === -1) {
    if (normalized.startsWith("src/")) {
      const rest = normalized.slice(4);
      const layer = rest.split("/")[0];
      return VALID_LAYERS.has(layer) ? layer : null;
    }
    return null;
  }
  const rest = normalized.slice(idx + marker.length);
  const layer = rest.split("/")[0];
  return VALID_LAYERS.has(layer) ? layer : null;
}

function resolveImportTargetLayer(source, currentFilename) {
  if (source.startsWith("@/")) {
    const seg = source.slice(2).split("/")[0];
    return VALID_LAYERS.has(seg) ? seg : null;
  }
  if (source.startsWith("./") || source.startsWith("../")) {
    const currentDir = path.posix.dirname(currentFilename.replace(/\\/g, "/"));
    const resolved = path.posix.normalize(path.posix.join(currentDir, source));
    return extractSrcLayer(resolved);
  }
  return null;
}

const cadencePlugin = {
  meta: {
    name: "cadence",
    version: "1.0.0",
  },
  rules: {
    "domain-determinism": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Enforce pure determinism under src/domain/ by forbidding wall-clock Date, Math.random, crypto.randomUUID, process, fetch, React, Next, Drizzle, and Node built-ins.",
        },
        schema: [],
      },
      create(context) {
        const forbiddenGlobals = new Set(["Date", "process", "fetch"]);
        const globalObjectNames = new Set(["globalThis", "window", "self", "global"]);

        function checkImportSource(node, sourceNode) {
          if (!sourceNode || typeof sourceNode.value !== "string") return;
          const reason = isForbiddenDomainImport(sourceNode.value);
          if (reason) {
            context.report({
              node,
              message: `Determinism/purity violation in src/domain/: importing ${reason} is forbidden.`,
            });
          }
        }

        function isShadowed(node, name) {
          let scope = context.sourceCode.getScope(node);
          while (scope) {
            if (scope.set && scope.set.has(name)) {
              const variable = scope.set.get(name);
              if (variable && variable.defs && variable.defs.length > 0) {
                return true;
              }
            }
            scope = scope.upper;
          }
          return false;
        }

        function getStaticPropertyName(memberNode) {
          if (!memberNode.computed && memberNode.property.type === "Identifier") {
            return memberNode.property.name;
          }
          if (
            memberNode.computed &&
            memberNode.property.type === "Literal" &&
            typeof memberNode.property.value === "string"
          ) {
            return memberNode.property.value;
          }
          return null;
        }

        return {
          ImportDeclaration(node) {
            checkImportSource(node, node.source);
          },
          ImportExpression(node) {
            checkImportSource(node, node.source);
          },
          ExportAllDeclaration(node) {
            checkImportSource(node, node.source);
          },
          ExportNamedDeclaration(node) {
            if (node.source) checkImportSource(node, node.source);
          },
          CallExpression(node) {
            if (
              node.callee.type === "Identifier" &&
              node.callee.name === "require" &&
              node.arguments.length >= 1 &&
              node.arguments[0].type === "Literal"
            ) {
              checkImportSource(node, node.arguments[0]);
            }
          },
          TSTypeReference(node) {
            if (node.typeName.type === "Identifier" && node.typeName.name === "Date") {
              if (!isShadowed(node, "Date")) {
                context.report({
                  node,
                  message:
                    "Determinism violation in src/domain/: referencing Date type is forbidden; use injected Clock / EpochMs.",
                });
              }
            }
          },
          Identifier(node) {
            if (!forbiddenGlobals.has(node.name)) return;
            const parent = node.parent;
            if (!parent) return;
            // Skip property keys, type annotations (handled by TSTypeReference), and declaration bindings
            if (
              (parent.type === "MemberExpression" &&
                parent.property === node &&
                !parent.computed) ||
              (parent.type === "Property" && parent.key === node && !parent.computed) ||
              (parent.type === "VariableDeclarator" && parent.id === node) ||
              (parent.type === "FunctionDeclaration" && parent.id === node) ||
              (parent.type === "TSTypeReference" && parent.typeName === node) ||
              (parent.type === "TSPropertySignature" && parent.key === node && !parent.computed) ||
              (parent.type === "ImportSpecifier" && parent.local === node)
            ) {
              return;
            }
            if (!isShadowed(node, node.name)) {
              context.report({
                node,
                message: `Determinism violation in src/domain/: referencing "${node.name}" is forbidden.`,
              });
            }
          },
          MemberExpression(node) {
            const propName = getStaticPropertyName(node);
            if (!propName) return;

            if (node.object.type === "Identifier") {
              const objName = node.object.name;
              if (objName === "Math" && propName === "random" && !isShadowed(node, "Math")) {
                context.report({
                  node,
                  message:
                    'Determinism violation in src/domain/: "Math.random" is forbidden; use injected Rng.',
                });
              } else if (
                objName === "crypto" &&
                propName === "randomUUID" &&
                !isShadowed(node, "crypto")
              ) {
                context.report({
                  node,
                  message:
                    'Determinism violation in src/domain/: "crypto.randomUUID" is forbidden; use injected Rng or caller-supplied ID.',
                });
              } else if (
                globalObjectNames.has(objName) &&
                (forbiddenGlobals.has(propName) || propName === "crypto") &&
                !isShadowed(node, objName)
              ) {
                context.report({
                  node,
                  message: `Determinism violation in src/domain/: "${objName}.${propName}" is forbidden.`,
                });
              }
            }
          },
        };
      },
    },
    "import-boundaries": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Enforce inward-only architectural layer boundaries across src/ (domain <- application <- infrastructure <- app).",
        },
        schema: [],
      },
      create(context) {
        const filename = context.filename;
        const sourceLayer = extractSrcLayer(filename);
        if (!sourceLayer) return {};

        const allowedTargets = LAYER_ALLOWLIST[sourceLayer];

        function checkImport(node, sourceNode) {
          if (!sourceNode || typeof sourceNode.value !== "string") return;
          const specifier = sourceNode.value;
          const targetLayer = resolveImportTargetLayer(specifier, filename);
          if (!targetLayer) return;

          if (!allowedTargets.has(targetLayer)) {
            context.report({
              node,
              message: `Architecture boundary violation: "${sourceLayer}" cannot import from "${targetLayer}" (${specifier}).`,
            });
          }
        }

        return {
          ImportDeclaration(node) {
            checkImport(node, node.source);
          },
          ImportExpression(node) {
            checkImport(node, node.source);
          },
          ExportAllDeclaration(node) {
            checkImport(node, node.source);
          },
          ExportNamedDeclaration(node) {
            if (node.source) checkImport(node, node.source);
          },
        };
      },
    },
  },
};

export default [
  {
    ignores: ["node_modules/**", ".next/**", "dist/**", "coverage/**", "cadence-git.sh"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      cadence: cadencePlugin,
    },
    rules: {
      "cadence/import-boundaries": "error",
    },
  },
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    plugins: {
      cadence: cadencePlugin,
    },
    rules: {
      "cadence/domain-determinism": "error",
    },
  },
];
