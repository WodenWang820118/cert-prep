/**
 * ESLint's part of the colour gate: no literal colour and no class of
 * Tailwind's own palette in templates, inline styles and class lists. Stylelint
 * checks the stylesheets (`stylelint.config.mjs`), and `src/tokens.css` is the
 * one place that may name a colour. The palette is also dropped from the theme,
 * so such a class would draw nothing.
 *
 * A palette class or a colour function cannot be anything else, so they are
 * found in every string. `#206` and `#feed` are also an issue number and a link
 * target, so a hex value counts only where a colour can stand.
 */
import type { Rule } from 'eslint';

const HEX = String.raw`(?<!url\(['"]?|[\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])`;
const FUNCTION = String.raw`\b(?:(?:rgb|hsl)a?|hwb|(?:ok)?(?:lab|lch))\(\s*(?:[\d.+-]|from\b|none\b|var\(|calc\(|$)|\bcolor\(\s*(?:from\b|srgb|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|--)`;
const PALETTE_CLASS = String.raw`(?<![\w-])(?:bg|text|border(?:-(?:[xytrblse]|bs|be))?|outline|(?:inset-)?ring(?:-offset)?|fill|stroke|(?:mask-[a-z]+-)?(?:from|via|to)|accent|caret|decoration|divide|(?:text-|drop-|inset-)?shadow|placeholder)-(?:black|white|(?:slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])`;
/** `bg-[#fff]` and `[color:#fff]`. */
const HEX_IN_CLASS = String.raw`(?:-\[|\[[a-z-]+:)[^\]\s]*${HEX}`;
/** `fill="#fff"` and `style="color: #fff"` in the text of an inline template. */
const HEX_IN_ATTRIBUTE = String.raw`(?:style|colou?r|fill|stroke)[\w.-]*\]?="[^"]*${HEX}`;

const EVERYWHERE = new RegExp(
  [FUNCTION, PALETTE_CLASS, HEX_IN_CLASS].join('|'),
  'i',
);
const COLOUR = new RegExp(`${HEX}|${FUNCTION}`, 'i');
const ONLY_HEX = new RegExp(String.raw`^\s*${HEX}\s*$`, 'i');
const TEMPLATE_HEX = new RegExp(HEX_IN_ATTRIBUTE, 'i');

/** Attributes, properties and variables whose value is, or holds, a colour. */
const COLOUR_PLACE =
  /class|style|css|colou?r|background|border|outline|shadow|fill|stroke|gradient/i;
/** Names whose value may be `#feed` without being a colour. */
const LINK_PLACE = /href|link|url|route|fragment|anchor|selector|hash/i;
/** Functions that take a colour as text. */
const COLOUR_CALL = /^(?:setProperty|addColorStop|setAttribute)$/;

/** Angular's `BindingType.Style`, as in `[style.color]`. */
const STYLE_BINDING = 3;

/** The nodes of both parsers, as far as the rule reads them. */
interface SyntaxNode {
  readonly type: string;
  readonly parent?: SyntaxNode;
  readonly name?: unknown;
  readonly value?: unknown;
  readonly text?: unknown;
  readonly key?: SyntaxNode;
  readonly keys?: readonly { readonly key?: unknown }[];
  readonly id?: SyntaxNode;
  readonly left?: SyntaxNode;
  readonly property?: SyntaxNode;
  readonly callee?: SyntaxNode;
  /** The kind of a binding: the parser puts the node's kind in `type`. */
  readonly __originalType?: unknown;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** `name` for `name`, `'name'` and `object.name`. */
function nameOf(node: SyntaxNode | undefined): string {
  return node === undefined
    ? ''
    : (text(node.name) ?? text(node.value) ?? nameOf(node.property));
}

/** What the nearest property, variable, assignment or call calls the value. */
function placeOf(node: SyntaxNode): { name: string; call: boolean } {
  for (let at = node.parent; at; at = at.parent) {
    switch (at.type) {
      case 'Property':
      case 'PropertyDefinition':
        return { name: nameOf(at.key), call: false };
      case 'VariableDeclarator':
        return { name: nameOf(at.id), call: false };
      case 'AssignmentExpression':
        return { name: nameOf(at.left), call: false };
      case 'CallExpression':
      case 'NewExpression':
        return { name: nameOf(at.callee), call: true };
    }
  }
  return { name: '', call: false };
}

function isColourInScript(node: SyntaxNode, value: string): boolean {
  if (EVERYWHERE.test(value)) return true;
  if (!COLOUR.test(value)) return false;
  const { name, call } = placeOf(node);
  if (call) return COLOUR_CALL.test(name) && ONLY_HEX.test(value);
  return (
    COLOUR_PLACE.test(name) ||
    (name === 'template' && TEMPLATE_HEX.test(value)) ||
    (ONLY_HEX.test(value) && !LINK_PLACE.test(name))
  );
}

function isColourInAttribute(node: SyntaxNode, value: string): boolean {
  return (
    EVERYWHERE.test(value) ||
    (COLOUR_PLACE.test(nameOf(node)) && COLOUR.test(value))
  );
}

/** The binding a part of an expression in a template belongs to. */
function bindingOf(node: SyntaxNode): SyntaxNode | undefined {
  let at = node.parent;
  while (at && at.type !== 'BoundAttribute') at = at.parent;
  return at ?? undefined;
}

function isColourInBinding(node: SyntaxNode, value: string): boolean {
  if (EVERYWHERE.test(value)) return true;
  const binding = COLOUR.test(value) ? bindingOf(node) : undefined;
  return (
    binding !== undefined &&
    (binding.__originalType === STYLE_BINDING ||
      COLOUR_PLACE.test(nameOf(binding)))
  );
}

const tokensOnly: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      token:
        'Use a colour token of apps/cert-prep/src/tokens.css instead of a literal colour or a palette class.',
    },
  },
  create(context) {
    const check =
      (
        read: (node: SyntaxNode) => unknown,
        isColour: (node: SyntaxNode, value: string) => boolean,
      ) =>
      (node: unknown): void => {
        const value = text(read(node as SyntaxNode));
        if (value !== undefined && isColour(node as SyntaxNode, value)) {
          context.report({ node: node as Rule.Node, messageId: 'token' });
        }
      };
    const anywhere = (_node: SyntaxNode, value: string): boolean =>
      EVERYWHERE.test(value);
    return {
      Literal: check((node) => node.value, isColourInScript),
      TemplateElement: check(
        (node) => (node.value as { readonly raw: string }).raw,
        isColourInScript,
      ),
      TextAttribute: check((node) => node.value, isColourInAttribute),
      // `[class.bg-red-500]="wrong"` names the class in the binding.
      BoundAttribute: check((node) => node.name, anywhere),
      LiteralPrimitive: check((node) => node.value, isColourInBinding),
      TemplateLiteralElement: check((node) => node.text, isColourInBinding),
      // `[class]="{ 'bg-red-500': wrong }"`: the keys are no nodes of their own.
      LiteralMap: check(
        (node) => node.keys?.map(({ key }) => text(key) ?? '').join(' '),
        anywhere,
      ),
    };
  },
};

export const colourTokensOnly = [
  {
    files: ['**/*.ts', '**/*.html'],
    ignores: ['**/*.spec.ts'],
    plugins: { 'colour-tokens': { rules: { 'tokens-only': tokensOnly } } },
    rules: { 'colour-tokens/tokens-only': 'error' as const },
  },
];
