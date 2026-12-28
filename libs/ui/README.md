# ui-helm

The styled layer of the spartan-ng components (alert, badge, button, collapsible,
dialog, empty, field, input, item, native-select, progress, radio-group,
separator, switch, tabs, textarea), imported as
`@spartan-ng/helm/*`. It is this project's own code; add a component with
`pnpm nx g @spartan-ng/cli:ui <name>`, then draw it with the tokens of
`apps/cert-prep/src/tokens.css` and leave out the parts nothing uses. Icons are
Lucide, drawn through the app's `app-icon` component. Do not add PrimeNG.
