import type { IRNode } from "@livewire/graph-ir";
import type { SandboxHandle } from "@livewire/sandbox";

export interface NodeContext {
  runId: string;
  payload: unknown;
  sandbox: SandboxHandle;
  log: (message: string, level?: "info" | "warn" | "error") => void;
}

export type NodeHandler = (
  node: IRNode,
  input: unknown,
  ctx: NodeContext
) => Promise<unknown>;

// ---------------------------------------------------------------------------
// ingress — passes the trigger payload through, optionally enriches it
// ---------------------------------------------------------------------------
const ingressHandler: NodeHandler = async (_node, input, _ctx) => {
  return input;
};

// ---------------------------------------------------------------------------
// branch — passes value through; routing is handled by edge `when` evaluation
// ---------------------------------------------------------------------------
const branchHandler: NodeHandler = async (_node, input, _ctx) => {
  return input;
};

// ---------------------------------------------------------------------------
// handler / transform — applies a JS expression from config.transform
// ---------------------------------------------------------------------------
const handlerHandler: NodeHandler = async (node, input, ctx) => {
  const transform = node.config["transform"] as string | undefined;
  if (!transform || transform.trim() === "") return input;

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      "output",
      "payload",
      `"use strict"; return (${transform});`
    );
    return fn(input, ctx.payload);
  } catch (err) {
    ctx.log(`handler transform error: ${String(err)}`, "warn");
    return input;
  }
};

// ---------------------------------------------------------------------------
// response — wraps output in a response envelope
// ---------------------------------------------------------------------------
const responseHandler: NodeHandler = async (node, input, _ctx) => {
  return {
    status: (node.config["statusCode"] as number | undefined) ?? 200,
    body: input,
  };
};

// ---------------------------------------------------------------------------
// code — executes config.code inside the sandbox (if available)
// ---------------------------------------------------------------------------
const codeHandler: NodeHandler = async (node, input, ctx) => {
  const code = node.config["code"] as string | undefined;
  if (!code || code.trim() === "") return input;

  if (!ctx.sandbox.available || !ctx.sandbox.exec) {
    ctx.log(
      "code node: sandbox unavailable, returning input unchanged",
      "warn"
    );
    return input;
  }

  try {
    return await ctx.sandbox.exec(code, input);
  } catch (err) {
    ctx.log(`code node exec error: ${String(err)}`, "error");
    return input;
  }
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const handlers: Record<string, NodeHandler> = {
  ingress: ingressHandler,
  branch: branchHandler,
  handler: handlerHandler,
  transform: handlerHandler,
  response: responseHandler,
  code: codeHandler,
};

export function getNodeHandler(type: string): NodeHandler {
  return handlers[type] ?? handlerHandler; // unknown types treated as handler
}
