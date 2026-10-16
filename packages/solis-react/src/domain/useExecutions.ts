import type {
  Action,
  AuthedHandle,
  ExecutionLog,
  ExecutionLogsInput,
  ExecutionObservation,
  ExecutionOperationError,
  ExecutionPage,
  ExecutionPayloadDescriptor,
  ExecutionPayloadInput,
  ExecutionResource,
  ExecutionScope,
  ExecutionSection,
  ExecutionState,
  ExecutionStep,
  ExecutionStepsInput,
  ListExecutionsInput,
  StatefulStub,
} from "@prismatic-io/solis-core";
import {
  createAction,
  queryKey,
  toExecutionError,
} from "@prismatic-io/solis-core/internal";
import { useCallback, useEffect, useMemo } from "react";
import { withSettled } from "../internal/loaders.js";
import { toResource } from "../internal/toResource.js";
import { unavailableAction } from "../internal/unavailableAction.js";
import { useApiHandle } from "../internal/useApiHandle.js";
import { useRead } from "../internal/useResource.js";
import { useResourceRefreshAction } from "../internal/useResourceRefreshAction.js";
import { useSelector } from "../internal/useSelector.js";
import {
  useConfirmedSessionScope,
  useResourceCache,
  useSessionState,
  useSessionToken,
} from "../PrismaticProvider.js";
import { useAction } from "./useAction.js";
import { useFeature } from "./useFeature.js";

type ObservationStub<T> = StatefulStub<ExecutionObservation<T>, T>;
const unavailablePayload = unavailableAction<
  ExecutionPayloadInput,
  ExecutionPayloadDescriptor | null,
  ExecutionOperationError
>(
  "The authenticated session is not confirmed.",
  "PRISMATIC_EXECUTION_FORBIDDEN",
);

const useExecutionGuard = () => {
  const requireExecutions = useFeature("executions");
  const { ready, isReady } = useConfirmedSessionScope();
  const guard = useCallback(() => {
    if (!isReady())
      throw Object.assign(
        new Error("The authenticated session is not confirmed."),
        {
          code: "PRISMATIC_EXECUTION_FORBIDDEN",
        },
      );
    requireExecutions();
  }, [isReady, requireExecutions]);
  return { ready, guard };
};

/** One cached observation per structural query and session, not per log or row. */
const useExecutionRead = <T>(
  operation: string,
  input: object | null,
  acquire: ((api: AuthedHandle) => Promise<unknown>) | null,
): ExecutionResource<T> => {
  const { ready, guard } = useExecutionGuard();
  const session = useSessionState();
  const cache = useResourceCache();
  const token = useSessionToken();
  const enabled = input !== null;
  const key = input ? `executions/${operation}/${queryKey(input)}` : null;
  useEffect(() => {
    if (key) return cache.observe(`${token}:${key}`);
  }, [cache, token, key]);
  const read = useRead(
    key && ready && acquire
      ? {
          key,
          load: async (api) => {
            guard();
            const stub = (await acquire(api)) as ObservationStub<T>;
            return withSettled<ObservationStub<T>, T>(stub, "execution");
          },
        }
      : null,
  );
  const selection = useSelector<T>(read.data?.stub);
  const refresh = useResourceRefreshAction({
    key,
    ready,
    guard,
    toError: toExecutionError,
  });
  const actions = useMemo(() => ({ refresh }), [refresh]);
  return useMemo(
    () =>
      toResource({
        enabled,
        error:
          session.error ?? (ready ? (read.error ?? selection.error) : null),
        data: ready
          ? selection.status === "ready"
            ? selection.value
            : read.data?.state
          : undefined,
        isRefreshing: read.isRefetching || refresh.status === "loading",
        actions,
        toError: toExecutionError,
      }),
    [
      enabled,
      ready,
      session.error,
      read.error,
      read.data,
      read.isRefetching,
      selection,
      refresh.status,
      actions,
    ],
  );
};

/** Instance history. Pass nextCursor back as cursor to observe the next page. */
export const useExecutions = (
  input: ListExecutionsInput | null,
): ExecutionResource<ExecutionPage<ExecutionState>> =>
  useExecutionRead(
    "list",
    input,
    input ? (api) => api.executions.list(input) : null,
  );

export const useExecution = (
  input: { instanceId: string; executionId: string } | null,
): ExecutionResource<ExecutionState> =>
  useExecutionRead(
    "get",
    input,
    input ? (api) => api.executions.get(input) : null,
  );

/** Real low-code step results, including CNI's trigger and body steps. */
export const useExecutionSteps = (
  input: ExecutionStepsInput | null,
): ExecutionResource<ExecutionPage<ExecutionStep>> =>
  useExecutionRead(
    "steps",
    input,
    input ? (api) => api.executions.steps(input) : null,
  );

/** Flat CNI sections. Low-code executions have an empty section page. */
export const useExecutionSections = (
  input: ExecutionScope | null,
): ExecutionResource<ExecutionPage<ExecutionSection>> =>
  useExecutionRead(
    "sections",
    input,
    input ? (api) => api.executions.sections(input) : null,
  );

export const useExecutionLogs = (
  input: ExecutionLogsInput | null,
): ExecutionResource<ExecutionPage<ExecutionLog>> =>
  useExecutionRead(
    "logs",
    input,
    input ? (api) => api.executions.logs(input) : null,
  );

/**
 * Mint a fresh authorized descriptor on each execute. The host performs GET/HEAD
 * directly; this hook never fetches, decodes, or caches payload bytes.
 */
export const useExecutionPayload = (): Action<
  ExecutionPayloadInput,
  ExecutionPayloadDescriptor | null,
  ExecutionOperationError
> => {
  const api = useApiHandle();
  const { ready, guard } = useExecutionGuard();
  const owned = useMemo(
    () => ({
      holders: 0,
      action: createAction<
        ExecutionPayloadInput,
        ExecutionPayloadDescriptor | null,
        ExecutionOperationError
      >({
        execute: async (input) => {
          guard();
          if (!api)
            throw Object.assign(new Error("Not authenticated."), {
              code: "PRISMATIC_EXECUTION_FORBIDDEN",
            });
          const data = await api.executions.payload(input);
          guard();
          return { status: "success", data };
        },
        toError: toExecutionError,
      }),
    }),
    [api, guard],
  );
  useEffect(() => {
    owned.holders += 1;
    return () => {
      owned.holders -= 1;
      queueMicrotask(() => {
        if (owned.holders === 0) owned.action.dispose();
      });
    };
  }, [owned]);
  return useAction(ready ? owned.action : unavailablePayload);
};
