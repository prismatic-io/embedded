import type { ExecutionPayloadSource } from "@prismatic-io/solis-core/protocol";
import { useExecutionPayload } from "@prismatic-io/solis-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import {
  fetchExecutionPayload,
  type PayloadView,
} from "#/lib/execution-payload";

const MAX_PREVIEW_CHARACTERS = 100_000;
type LoadState =
  | { status: "idle" | "loading" | "empty" }
  | { status: "error"; message: string }
  | { status: "success"; view: PayloadView };

export function ExecutionPayloadInspector({
  instanceId,
  executionId,
  selection,
  onClose,
}: {
  instanceId: string;
  executionId: string;
  selection: { label: string; source: ExecutionPayloadSource };
  onClose: () => void;
}) {
  const payload = useExecutionPayload();
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const load = async ({ downloadOnly = false } = {}) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setState({ status: "loading" });
    try {
      // The frame only mints a descriptor. Payload bytes are fetched by this host.
      const result = await payload.execute({
        instanceId,
        executionId,
        source: selection.source,
      });
      abort.signal.throwIfAborted();
      if (result.status === "error") throw result.error;
      const descriptor = result.data;
      if (!descriptor) {
        setState({ status: "empty" });
        return;
      }
      const view = await fetchExecutionPayload({
        descriptor,
        signal: abort.signal,
        downloadOnly,
      });
      abort.signal.throwIfAborted();
      setState(view ? { status: "success", view } : { status: "empty" });
    } catch (error) {
      if (!abort.signal.aborted)
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{selection.label}</CardTitle>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Loaded only on request, directly from signed storage. The demo limits
          inspection to 20 MiB. MessagePack binary fields remain downloadable
          files.
        </p>
        <Button
          variant="outline"
          disabled={state.status === "loading"}
          onClick={() => void load()}
        >
          {state.status === "loading"
            ? "Loading payload…"
            : state.status === "idle"
              ? "Load payload"
              : "Reload with fresh link"}
        </Button>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">
            Download without preview (including larger payloads)
          </summary>
          <p className="my-2">
            This explicitly loads the complete file into browser memory without
            decoding it. Large files may use significant memory.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={state.status === "loading"}
            onClick={() => void load({ downloadOnly: true })}
          >
            Fetch complete file
          </Button>
        </details>
        {state.status === "loading" && (
          <div className="flex items-center gap-2 text-sm">
            <output>Fetching requested data…</output>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                controller.current?.abort();
                setState({ status: "idle" });
              }}
            >
              Cancel
            </Button>
          </div>
        )}
        {state.status === "empty" && (
          <p className="text-sm text-muted-foreground">
            No stored payload is available.
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {state.message} Cross-origin storage must allow this host’s GET/HEAD
            requests.
          </p>
        )}
        {state.status === "success" && (
          <>
            <p className="text-xs text-muted-foreground">
              {state.view.bytes.toLocaleString()} bytes loaded
            </p>
            {state.view.text !== null && (
              <>
                <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-4 text-xs">
                  {state.view.text.slice(0, MAX_PREVIEW_CHARACTERS)}
                </pre>
                {state.view.text.length > MAX_PREVIEW_CHARACTERS && (
                  <p className="text-xs text-muted-foreground">
                    Preview truncated. Download the complete payload below.
                  </p>
                )}
              </>
            )}
            {state.view.files.map((file) => (
              <PayloadFile key={file.label} {...file} />
            ))}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function PayloadFile({ label, blob }: { label: string; blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return (
    url && (
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <a
            href={url}
            download={label}
            className="underline underline-offset-4"
          >
            Download {label}
          </a>
          <span className="text-xs text-muted-foreground">
            {blob.size.toLocaleString()} bytes
          </span>
          {blob.type === "application/pdf" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPreview(!preview)}
            >
              {preview ? "Hide PDF preview" : "Preview PDF"}
            </Button>
          )}
        </div>
        {preview && (
          <iframe
            title={`PDF preview: ${label}`}
            src={url}
            sandbox=""
            className="h-96 w-full rounded-md border"
          />
        )}
      </div>
    )
  );
}
