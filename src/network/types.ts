export type NodeKind = 'device' | 'router' | 'server' | 'tower' | 'destination';

export interface NetworkNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Normalized position [0..1] on the map canvas */
  x: number;
  y: number;
}

export type LinkState = 'fast' | 'normal' | 'slow' | 'off';

export interface NetworkLink {
  id: string;
  a: string;
  b: string;
  baseCost: number;
  state: LinkState;
}

export interface RouteResult {
  /** Ordered list of node IDs from start to end */
  nodePath: string[];
  /** Ordered list of link IDs traversed */
  linkPath: string[];
  /** Total computed cost */
  totalCost: number;
}

export interface SequencedItem<T> {
  seq: number;
  data: T;
}
