import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const RAW_HEX_OR_PX_RE = /(?:#[0-9a-fA-F]{3,8}\b|\[[^\]]*\d+px[^\]]*\])/;
const PHYSICAL_DIR_RE =
  /(?:^|[\s:'"`])(?:[a-z-]+:)*(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right)(?:-|\b)/;

/**
 * Custom Ilm Design System ESLint plugin (see DESIGN.md).
 * Enforces semantic token usage (no raw #hex or arbitrary [..px]) and
 * logical CSS properties for full LTR/RTL parity.
 */
const ilmDesignSystemPlugin = {
  rules: {
    'no-raw-values': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow raw hex colors and arbitrary px values in component styles; use DESIGN.md tokens.' },
        schema: [],
      },
      create(context) {
        function checkText(node, text) {
          const match = RAW_HEX_OR_PX_RE.exec(text);
          if (match) {
            context.report({
              node,
              message: `Avoid raw value "${match[0]}" in component styles. Use semantic tokens from DESIGN.md / globals.css instead.`,
            });
          }
        }
        return {
          JSXAttribute(node) {
            if (node.name?.name !== 'className') return;
            const val = node.value;
            if (!val) return;
            if (val.type === 'Literal' && typeof val.value === 'string') {
              checkText(val, val.value);
            } else if (val.type === 'JSXExpressionContainer') {
              const expr = val.expression;
              if (expr.type === 'Literal' && typeof expr.value === 'string') {
                checkText(expr, expr.value);
              } else if (expr.type === 'TemplateLiteral') {
                for (const q of expr.quasis) checkText(q, q.value.raw);
              }
            }
          },
        };
      },
    },
    'logical-properties': {
      meta: {
        type: 'problem',
        docs: { description: 'Enforce logical CSS utilities (ms/me/ps/pe/start/end/text-start/text-end) for RTL parity.' },
        schema: [],
      },
      create(context) {
        function checkText(node, text) {
          const match = PHYSICAL_DIR_RE.exec(text);
          if (match) {
            context.report({
              node,
              message: `Use logical CSS utilities (ms-/me-/ps-/pe-/start-/end-/text-start/text-end) instead of physical "${match[0].trim()}" for RTL parity.`,
            });
          }
        }
        return {
          JSXAttribute(node) {
            if (node.name?.name !== 'className') return;
            const val = node.value;
            if (!val) return;
            if (val.type === 'Literal' && typeof val.value === 'string') {
              checkText(val, val.value);
            } else if (val.type === 'JSXExpressionContainer') {
              const expr = val.expression;
              if (expr.type === 'Literal' && typeof expr.value === 'string') {
                checkText(expr, expr.value);
              } else if (expr.type === 'TemplateLiteral') {
                for (const q of expr.quasis) checkText(q, q.value.raw);
              }
            }
          },
        };
      },
    },
  },
};

/**
 * Flat config. Next 16 removed `next lint` and the `eslint` key in next.config.js,
 * so linting is eslint's own CLI against this file.
 */
const config = [
  {
    /*
     * The generated fallback-voice engine is excluded along with the usual
     * machinery. It is a 1.8 MB minified bundle produced by
     * apps/api/scripts/build-robotic-voice.mjs, and linting it produced four
     * thousand warnings about code nobody wrote and cannot change. It is also
     * already covered where it matters — the artifact is asserted on by
     * robotic-voice.test.ts, and its behaviour is verified in a real browser.
     */
    ignores: [
      '.next/**',
      'node_modules/**',
      'next-env.d.ts',
      'public/vendor/**',
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    plugins: {
      'ilm-design-system': ilmDesignSystemPlugin,
    },
    rules: {
      // Off deliberately. The idiomatic client shape here is
      // `useEffect(() => { setLoading(true); fetch().then(setState) }, [dep])`:
      // the effect synchronises with an external system (the API), which is
      // exactly what effects are for. The rule targets derived state computed
      // in an effect, and rewriting all 46 sites onto a data library would be a
      // much larger change with no user-visible benefit. Revisit if the data
      // layer changes; individual sites are still reviewed in code review.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // Strict token & logical-CSS enforcement on design-system-governed components.
    // Expanded progressively across PRs (a)–(f).
    files: [
      'src/app/[locale]/savant/**/*.{ts,tsx}',
      'src/app/[locale]/verify/**/*.{ts,tsx}',
      'src/components/Skeletons.tsx',
      'src/components/QuickJumpModal.tsx',
      'src/components/FirstRunInvitation.tsx',
    ],
    rules: {
      'ilm-design-system/no-raw-values': 'error',
      'ilm-design-system/logical-properties': 'error',
    },
  },
];

export default config;
