import { DocsSlotComponent } from "./docs-slot.component";

const meta = {
  title: "Components/DocsSlotComponent",
  component: DocsSlotComponent,
};

export default meta;

export const Default = {
  args: {
    "slot": "docs.layout.site"
  },
  render: (args: { slot: string }) => ({
    props: args,
    template: `
      <docs-slot [slot]="slot">
        <p class="docs-slot-default">Default content projected into the "{{ slot }}" slot.</p>
        <p class="docs-slot-default">Third-party panels registered for this slot render beside the projected content.</p>
      </docs-slot>
    `,
  }),
};
