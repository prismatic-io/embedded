/**
 * Pipeline CRM: a connector for the example app's pretend sales CRM.
 * Build with `npm run build`; publish with `npm run publish`.
 */

import { component } from "@prismatic-io/spectral";
import actions from "./actions";
import connections from "./connections";

export default component({
  key: "pipeline-crm",
  public: false,
  display: {
    label: "Pipeline CRM",
    description: "Find, create, and update contacts in Pipeline CRM, a sales CRM.",
    iconPath: "icon.png",
  },
  actions,
  connections,
});
