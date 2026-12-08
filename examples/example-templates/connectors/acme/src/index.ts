/**
 * The Acme connector: Acme's own actions, triggers, and data sources for
 * Prismatic's embedded workflow builder and low-code integrations.
 *
 * Build with `npm run build`; publish with `npm run publish`.
 * https://prismatic.io/docs/custom-connectors/
 */

import { component } from "@prismatic-io/spectral";
import actions from "./actions";
import connections from "./connections";
import dataSources from "./dataSources";
import triggers from "./triggers";

export default component({
  key: "acme-app",
  public: false,
  display: {
    label: "Acme App",
    description:
      "Work with contacts and issues in Acme: create and update records, and start workflows when they change.",
    iconPath: "icon.png",
  },
  actions,
  triggers,
  dataSources,
  connections,
});
