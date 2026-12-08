import type {
  ConfigurationResource,
  JsonSchema,
  Ui,
} from "@prismatic-io/solis-react";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { FormLayout } from "@/prismatic/configuration-forms";
import {
  type ServerFunctionQuery,
  useServerFunctionQuery,
} from "@/prismatic/use-server-function-query";

/**
 * The values the Contact Import integration saves: the Legacy CRM record type
 * to import, and for each Acme contact field, the Legacy CRM field to read.
 * This mirrors the schema in `integrations/contact-import`. Prismatic
 * validates saved values against that schema, so this type only helps the form.
 */
export interface ContactImportConfiguration {
  recordType: string;
  fieldMapping: Record<string, string | undefined>;
}

/** What the Contact Import integration's server functions return. */
interface RecordType {
  name: string;
  label: string;
  custom: boolean;
}

interface Field {
  name: string;
  label: string;
  type: string;
}

interface SampleRecord {
  record: Record<string, string | number | null> | null;
  acmeContact: Record<string, string>;
}

/**
 * Names that suggest a source field holds an Acme field, compared without
 * case, punctuation, or a Salesforce-style "__c" suffix.
 */
const SUGGESTED_SOURCES: Record<string, string[]> = {
  email: ["email", "workemail", "emailaddress"],
  firstName: ["firstname", "givenname", "first"],
  lastName: ["lastname", "surname", "familyname", "last"],
  phone: ["phone", "mobilephone", "mobile", "phonenumber"],
  company: ["company", "accountname", "employer", "organization"],
  title: ["title", "jobtitle", "jobrole"],
  status: ["status", "leadstatus", "lifecyclestage"],
};

const normalize = (name: string) =>
  name
    .replace(/__c$/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

/** Suggests a mapping for a record type's fields, by field name. */
function suggestMapping(fields: Field[]): Record<string, string | undefined> {
  const mapping: Record<string, string | undefined> = {};
  for (const [acmeField, candidates] of Object.entries(SUGGESTED_SOURCES)) {
    mapping[acmeField] = fields.find((field) =>
      candidates.includes(normalize(field.name)),
    )?.name;
  }
  return mapping;
}

/** Leaves a field unmapped. Radix Select can't use an empty string as a value. */
const UNMAPPED = "__unmapped__";

export interface AcmeField {
  key: string;
  title: string;
  required: boolean;
}

const FIELD_MAPPING_SCOPE = "#/properties/fieldMapping/properties/";

/** Every `scope` in a JSON Forms layout, in the order the layout lists them. */
function scopesOf(uiSchema: unknown): string[] {
  if (!uiSchema || typeof uiSchema !== "object") return [];
  const { scope, elements } = uiSchema as {
    scope?: string;
    elements?: unknown[];
  };
  return [
    ...(scope ? [scope] : []),
    ...(elements ?? []).flatMap((element) => scopesOf(element)),
  ];
}

/**
 * Reads the Acme fields to map from the configuration's JSON Schema rather
 * than hard-coding them, so a new field in the integration shows up here
 * without an app change. The integration sets each `title` with zod's
 * `.meta()`. JSON Schema properties have no order, so the order comes from the
 * integration's `ui` layout, when it's a JSON Forms `uiSchema`.
 */
export function acmeFieldsFromSchema(
  schema: JsonSchema,
  ui: Ui | null | undefined,
): AcmeField[] {
  if (typeof schema !== "object") return [];
  const properties = schema.properties as
    | Record<
        string,
        { properties?: Record<string, { title?: string }>; required?: string[] }
      >
    | undefined;
  const fieldMapping = properties?.fieldMapping;
  // `ui` can also be a "custom" layout, which only its own app understands.
  const uiSchema = ui?.type === "uiSchema" ? ui.value : null;
  const order = scopesOf(uiSchema)
    .filter((scope) => scope.startsWith(FIELD_MAPPING_SCOPE))
    .map((scope) => scope.slice(FIELD_MAPPING_SCOPE.length));
  const position = (key: string) =>
    order.includes(key) ? order.indexOf(key) : order.length;
  return Object.entries(fieldMapping?.properties ?? {})
    .map(([key, field]) => ({
      key,
      title: field.title ?? key,
      required: fieldMapping?.required?.includes(key) ?? false,
    }))
    .sort((a, b) => position(a.key) - position(b.key));
}

/**
 * The setup screen for the Contact Import integration, built entirely with
 * Acme's own components. Prismatic supplies the data: the JSON Schema of the
 * configuration, and three server functions that read the customer's
 * Legacy CRM:
 *
 * - `listRecordTypes` for the record type picker,
 * - `listFields` for the field mapper's choices,
 * - `getSampleRecord` for the live preview, which maps a sample record with
 *   the unsaved mapping, using the same code the import flow uses.
 *
 * `layout` is `wizard` (one question per step) or `single-page`.
 */
export function ContactImportForm({
  configuration,
  initialValues,
  busy,
  submitLabel,
  fieldErrors,
  onSubmit,
  onCancel,
  layout = "wizard",
}: {
  configuration: ConfigurationResource;
  /** The values the integration's `init` suggested. */
  initialValues: ContactImportConfiguration;
  busy: boolean;
  submitLabel: string;
  /** Validation errors Prismatic returned from the last save, by JSON path. */
  fieldErrors: { path: string | null; message: string }[];
  onSubmit: (values: ContactImportConfiguration) => void;
  onCancel?: () => void;
  layout?: FormLayout;
}) {
  const [step, setStep] = useState<"recordType" | "mapping">("recordType");
  const [values, setValues] =
    useState<ContactImportConfiguration>(initialValues);
  const showMapping = layout === "single-page" || step === "mapping";

  const recordTypes = useServerFunctionQuery<
    Record<string, never>,
    RecordType[]
  >(configuration, "listRecordTypes", {});
  const fields = useServerFunctionQuery<{ recordType: string }, Field[]>(
    configuration,
    "listFields",
    values.recordType ? { recordType: values.recordType } : null,
  );
  // Sends the unsaved mapping, so the preview follows every change.
  const preview = useServerFunctionQuery<
    ContactImportConfiguration,
    SampleRecord
  >(
    configuration,
    "getSampleRecord",
    showMapping && values.recordType ? values : null,
  );

  // When a record type's fields finish loading and nothing is mapped yet,
  // suggest a mapping so the customer only has to check it.
  const previousFieldsStatus = useRef(fields.status);
  useEffect(() => {
    const justLoaded =
      previousFieldsStatus.current !== "success" && fields.status === "success";
    previousFieldsStatus.current = fields.status;
    if (!justLoaded) return;
    setValues((current) =>
      Object.values(current.fieldMapping).some(Boolean)
        ? current
        : { ...current, fieldMapping: suggestMapping(fields.data) },
    );
  }, [fields.status, fields.data]);

  if (configuration.status !== "success") return null;
  const acmeFields = acmeFieldsFromSchema(
    configuration.data.schema,
    configuration.data.ui,
  );
  const missing = acmeFields.filter(
    (field) => field.required && !values.fieldMapping[field.key],
  );

  const chooseRecordType = (recordType: string) => {
    if (recordType === values.recordType) return;
    // A new record type has different fields, so the old mapping can't carry over.
    setValues({ recordType, fieldMapping: {} });
  };

  const mapField = (acmeField: string, crmField: string) =>
    setValues((current) => ({
      ...current,
      fieldMapping: {
        ...current.fieldMapping,
        [acmeField]: crmField === UNMAPPED ? undefined : crmField,
      },
    }));

  const recordTypePicker = (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="font-medium">Where do you keep your people?</h3>
        <p className="text-sm text-muted-foreground">
          Choose the Legacy CRM record type to import into Acme as contacts.
        </p>
      </div>
      {recordTypes.status === "error" ? (
        <p className="text-sm text-destructive">{recordTypes.error}</p>
      ) : !recordTypes.data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading record types from
          Legacy CRM…
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {recordTypes.data.map((recordType) => (
            <button
              key={recordType.name}
              type="button"
              onClick={() => chooseRecordType(recordType.name)}
              className={cn(
                "rounded-lg border p-4 text-left transition-colors hover:bg-accent",
                values.recordType === recordType.name &&
                  "border-primary ring-2 ring-primary/30",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{recordType.label}</span>
                {recordType.custom ? (
                  <Badge variant="outline">Custom</Badge>
                ) : null}
              </div>
              <code className="text-xs text-muted-foreground">
                {recordType.name}
              </code>
            </button>
          ))}
        </div>
      )}
    </section>
  );

  const fieldMapper = (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="flex flex-col gap-4">
        <div>
          <h3 className="font-medium">Map fields</h3>
          <p className="text-sm text-muted-foreground">
            For each Acme contact field, choose the{" "}
            <code>{values.recordType}</code> field to read.
          </p>
        </div>
        {fields.status === "error" ? (
          <p className="text-sm text-destructive">{fields.error}</p>
        ) : null}
        {acmeFields.map((acmeField) => {
          const error = fieldErrors.find(({ path }) =>
            path?.endsWith(acmeField.key),
          );
          return (
            <div
              key={acmeField.key}
              className="grid grid-cols-[8rem_1fr] items-center gap-3"
            >
              <Label htmlFor={`map-${acmeField.key}`}>
                {acmeField.title}
                {acmeField.required ? (
                  <span className="text-destructive">*</span>
                ) : null}
              </Label>
              <div>
                <Select
                  value={values.fieldMapping[acmeField.key] ?? UNMAPPED}
                  onValueChange={(value) => mapField(acmeField.key, value)}
                  disabled={fields.status !== "success"}
                >
                  <SelectTrigger id={`map-${acmeField.key}`} className="w-full">
                    <SelectValue placeholder="Loading fields…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNMAPPED}>Don't sync</SelectItem>
                    {fields.data?.map((field) => (
                      <SelectItem key={field.name} value={field.name}>
                        {field.label}{" "}
                        <span className="text-muted-foreground">
                          ({field.name})
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {error ? (
                  <p className="mt-1 text-xs text-destructive">
                    {error.message}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>

      <MappingPreview
        acmeFields={acmeFields}
        mapping={values.fieldMapping}
        preview={preview}
      />
    </div>
  );

  const submit = (
    <>
      <Button type="submit" disabled={busy || missing.length > 0}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        {submitLabel}
      </Button>
      {missing.length > 0 ? (
        <span className="text-sm text-muted-foreground">
          Map {missing.map(({ title }) => title).join(" and ")} to continue.
        </span>
      ) : null}
    </>
  );
  const cancel = onCancel ? (
    <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
      Cancel
    </Button>
  ) : null;
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSubmit(values);
  };

  if (layout === "single-page") {
    return (
      <form className="flex flex-col gap-8" onSubmit={handleSubmit}>
        {recordTypePicker}
        {values.recordType ? fieldMapper : null}
        <div className="flex items-center gap-2 border-t pt-6">
          {cancel}
          {submit}
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Steps step={step} />

      {step === "recordType" ? (
        <>
          {recordTypePicker}
          <div className="flex gap-2">
            <Button
              disabled={!values.recordType}
              onClick={() => setStep("mapping")}
            >
              Next: map fields <ArrowRight data-icon="inline-end" />
            </Button>
            {cancel}
          </div>
        </>
      ) : (
        <form className="flex flex-col gap-6" onSubmit={handleSubmit}>
          {fieldMapper}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep("recordType")}
              disabled={busy}
            >
              Back
            </Button>
            {submit}
          </div>
        </form>
      )}
    </div>
  );
}

function Steps({ step }: { step: "recordType" | "mapping" }) {
  const steps = [
    { id: "recordType", label: "Choose a record type" },
    { id: "mapping", label: "Map fields and preview" },
  ] as const;
  const current = steps.findIndex(({ id }) => id === step);
  return (
    <ol className="flex items-center gap-3 text-sm">
      {steps.map(({ id, label }, index) => (
        <li key={id} className="flex items-center gap-3">
          {index > 0 ? <span className="h-px w-8 bg-border" /> : null}
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-full border text-xs",
              index < current &&
                "border-primary bg-primary text-primary-foreground",
              index === current && "border-primary text-primary",
            )}
          >
            {index < current ? <Check className="size-3" /> : index + 1}
          </span>
          <span
            className={cn(
              index === current ? "font-medium" : "text-muted-foreground",
            )}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Shows a sample Legacy CRM record and the Acme contact the current mapping
 * makes from it. The integration's `getSampleRecord` server function does the
 * mapping with the same code its flow uses.
 */
function MappingPreview({
  acmeFields,
  mapping,
  preview,
}: {
  acmeFields: AcmeField[];
  mapping: ContactImportConfiguration["fieldMapping"];
  preview: ServerFunctionQuery<SampleRecord>;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-medium">Preview in Acme</h3>
          <p className="text-sm text-muted-foreground">
            A sample record from Legacy CRM, as Acme will receive it.
          </p>
        </div>
        {preview.status === "loading" ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : null}
      </div>
      {preview.status === "error" ? (
        <p className="text-sm text-destructive">{preview.error}</p>
      ) : null}
      {preview.data?.record === null ? (
        <p className="text-sm text-muted-foreground">
          This record type has no records to preview.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Acme field</TableHead>
              <TableHead>From Legacy CRM</TableHead>
              <TableHead>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {acmeFields.map((field) => (
              <TableRow key={field.key}>
                <TableCell className="font-medium">{field.title}</TableCell>
                <TableCell>
                  {mapping[field.key] ? (
                    <code className="text-xs">{mapping[field.key]}</code>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  {preview.data?.acmeContact[field.key] ?? (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
