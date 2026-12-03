// Types shared across canvas-engine components

export interface NodeOverlay {
  /** Node is currently executing */
  active: boolean;
  /** Node has finished in this run */
  completed: boolean;
  /** Node threw an error */
  hasError: boolean;
  /** Failure message (from node_failed) */
  error?: string;
  /** Value that entered the node */
  input?: unknown;
  /** Value that exited the node */
  output?: unknown;
  /** Timestamp when node became active (for animation sequencing) */
  activatedAt?: number;
}

export interface EdgeOverlay {
  /** Edge has fired in this run */
  fired: boolean;
  /** Timestamp when the edge fired (for token animation) */
  firedAt?: number;
  /** Whether the graph is currently running (for idle animation) */
  runActive?: boolean;
}

export interface RunOverlayState {
  nodeOverlays: Map<string, NodeOverlay>;
  edgeOverlays: Map<string, EdgeOverlay>;
  runActive: boolean;
}
