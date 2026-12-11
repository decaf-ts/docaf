import { DocsCodeComponent } from "./docs-code.component";

const meta = {
  title: "Components/DocsCodeComponent",
  component: DocsCodeComponent,
};

export default meta;

export const Default = {
  args: {
    "code": "const greeting = 'hello docaf';",
    "language": "ts"
  },
};

export const WithLineNumbers = {
  args: {
    "code": "function add(a: number, b: number) {\n  return a + b;\n}",
    "language": "ts",
    "lineNumbers": true
  },
};
