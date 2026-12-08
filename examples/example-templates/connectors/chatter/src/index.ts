/**
 * Chatter: a connector for the example app's pretend team chat app.
 * Build with `npm run build`; publish with `npm run publish`.
 */

import { component } from "@prismatic-io/spectral";
import actions from "./actions";
import connections from "./connections";
import dataSources from "./dataSources";

export default component({
  key: "chatter",
  public: false,
  display: {
    label: "Chatter",
    description: "Post messages to channels in Chatter, a team chat app.",
    iconPath: "icon.png",
  },
  actions,
  dataSources,
  connections,
});
