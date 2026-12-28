export type RuntimeLoadCode =
  | "SOLIS_RUNTIME_INCOMPATIBLE"
  | "SOLIS_RUNTIME_INTEGRITY"
  | "SOLIS_RUNTIME_LOAD_FAILED";

export class RuntimeLoadError extends Error {
  override readonly name = "RuntimeLoadError";
  constructor(
    readonly code: RuntimeLoadCode,
    message: string,
  ) {
    super(message);
  }
}

export const sessionError = (disposed: boolean) =>
  Object.assign(
    new Error(
      disposed
        ? "Native client was disposed."
        : "The native session changed. Read from the current client.",
    ),
    {
      code: disposed
        ? "PRISMATIC_ACTION_DISPOSED"
        : "PRISMATIC_SESSION_REVOKED",
    },
  );
