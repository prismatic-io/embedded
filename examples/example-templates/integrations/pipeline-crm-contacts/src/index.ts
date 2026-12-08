import { componentManifests, integration } from "@prismatic-io/spectral";
import documentation from "../documentation.md";
import { integrationConfiguration } from "./configuration";
import flows from "./flows";

/** This integration calls Pipeline CRM's and Acme's APIs directly, so the registry is empty. */
export const componentRegistry = componentManifests({});

export { integrationConfiguration } from "./configuration";

export default integration({
  name: "Pipeline CRM Contacts",
  description: "Creates and updates Pipeline CRM contacts from your Acme contacts",
  category: "CRM",
  labels: ["headless", "example", "one-click", "agent-tools"],
  iconPath: "icon.png",
  documentation,
  flows,
  configuration: integrationConfiguration,
  componentRegistry,
});
