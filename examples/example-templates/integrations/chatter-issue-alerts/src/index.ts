import { componentManifests, integration } from "@prismatic-io/spectral";
import documentation from "../documentation.md";
import { integrationConfiguration } from "./configuration";
import flows from "./flows";

/** This integration calls Chatter's and Acme's APIs directly, so the registry is empty. */
export const componentRegistry = componentManifests({});

export { integrationConfiguration } from "./configuration";

export default integration({
  name: "Chatter Issue Alerts",
  description: "Posts Acme issue alerts to a Chatter channel you choose",
  category: "Communication",
  labels: ["headless", "example", "one-click", "agent-tools"],
  iconPath: "icon.png",
  documentation,
  flows,
  configuration: integrationConfiguration,
  componentRegistry,
});
