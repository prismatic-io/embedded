import { input, util } from "@prismatic-io/spectral";

/** Blank optional inputs arrive as "". Turn them into undefined so they're left out of requests. */
export const optionalString = (value: unknown): string | undefined => {
  const text = util.types.toString(value).trim();
  return text === "" ? undefined : text;
};

export const connectionInput = input({
  label: "Pipeline CRM Connection",
  type: "connection",
  required: true,
  comments: "The Pipeline CRM workspace to use.",
});

export const contactIdInput = input({
  label: "Contact ID",
  type: "string",
  required: true,
  example: "ct_5n8b2v6c1x9z4m7k3j0h",
  comments: "The Pipeline CRM contact's ID, such as one returned by Search Contacts.",
  clean: (value) => util.types.toString(value).trim(),
});

/** Contact fields. Email is required; blank fields are left out (and left unchanged on update). */
export const contactFields = {
  email: input({
    label: "Email",
    type: "string",
    required: true,
    example: "ada@example.com",
    comments: "The contact's email address.",
    clean: (value) => util.types.toString(value).trim(),
  }),
  firstName: input({
    label: "First Name",
    type: "string",
    required: false,
    example: "Ada",
    comments: "The contact's first name.",
    clean: optionalString,
  }),
  lastName: input({
    label: "Last Name",
    type: "string",
    required: false,
    example: "Lovelace",
    comments: "The contact's last name.",
    clean: optionalString,
  }),
  phone: input({
    label: "Phone",
    type: "string",
    required: false,
    example: "+1 555 0100",
    comments: "The contact's phone number.",
    clean: optionalString,
  }),
  company: input({
    label: "Company",
    type: "string",
    required: false,
    example: "Analytical Engines Ltd.",
    comments: "The company the contact works for.",
    clean: optionalString,
  }),
  jobTitle: input({
    label: "Job Title",
    type: "string",
    required: false,
    example: "Head of Engineering",
    comments: "The contact's job title.",
    clean: optionalString,
  }),
  lifecycleStage: input({
    label: "Lifecycle Stage",
    type: "string",
    required: false,
    example: "customer",
    comments: "Where the contact is in your sales process, such as lead or customer.",
    clean: optionalString,
  }),
};
