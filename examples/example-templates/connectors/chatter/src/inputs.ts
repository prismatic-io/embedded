import { input } from "@prismatic-io/spectral";

export const connectionInput = input({
  label: "Chatter Connection",
  type: "connection",
  required: true,
  comments: "The Chatter workspace to use.",
});
