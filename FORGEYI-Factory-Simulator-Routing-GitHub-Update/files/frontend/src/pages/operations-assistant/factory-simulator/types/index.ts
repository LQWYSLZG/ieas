/**
 * TypeScript interfaces for the Factory Floor Simulator.
 * Matches the backend Pydantic models for the complete DES.
 */

// ═══════════════════════════════════════════════════════════════════════
// ELEMENT TYPES
// ═══════════════════════════════════════════════════════════════════════

export type ElementType = "source" | "station" | "buffer" | "sink" | "operator_pool";

export interface LineInfo {
  product?: string | null;
  id: string;
  name: string;
  target_throughput?: number | null;  // Line_Target units/hr; null => fall back to global target
  takt_time?: number | null;          // line takt seconds; null => derive from target throughput
  priority?: number;                  // Priority_By_Line ordering; lower = higher priority
}

export interface Operation {
  observed_operator_ids?: string[];
  name: string;                 // 1-50 chars
  cycle_time: number;           // positive seconds
  min_ct?: number;              // fastest observed CT (variability)
  max_ct?: number;              // slowest observed CT (variability)
  operators_required: number;   // >= 0 (0 = automated)
}

export interface Source {
  id: string;
  name: string;
  element_type: "source";
  x: number;
  y: number;
  arrival_rate: number;       // raw units per hour, zero for automatic feed
  batch_size: number;         // units per arrival (default 1)
  variability: number;        // 0-1 (0=constant, 1=high)
  split_mode?: SplitMode;     // routing when 2+ outgoing connections
  line_id?: string | null;    // line this source belongs to; null => auto-resolve by connectivity
}

/** How a unit is routed when an element splits to multiple downstream paths. */
export type SplitMode = "either" | "all";

export interface Station {
  id: string;
  name: string;
  element_type: "station";
  x: number;
  y: number;
  cycle_time: number;         // seconds per unit
  num_machines: number;       // parallel machines (default 1)
  operators_required: number; // operators needed (0=automated)
  has_machine?: boolean;      // whether a machine does the work (default true)
  reliability: number;        // uptime % (100=never breaks)
  scrap_rate: number;         // % of units scrapped
  setup_time: number;         // seconds for changeover
  variability: number;        // 0-1 cycle time variability
  operations: Operation[];    // Ordered default recipe
  line_operations?: Record<string, Operation[]>;
  split_mode?: SplitMode;     // routing when 2+ outgoing connections
  line_ids?: string[];        // lines this station serves; empty => auto, one => dedicated, many => shared
  shared_schedule?: "fcfs" | "round_robin" | "priority"; // how a shared station orders work across lines
}

export interface Buffer {
  id: string;
  name: string;
  element_type: "buffer";
  x: number;
  y: number;
  capacity: number;           // max WIP units (999=infinite)
  line_id?: string | null;    // line this buffer belongs to; null => auto-resolve by connectivity
}

export interface Sink {
  id: string;
  name: string;
  element_type: "sink";
  x: number;
  y: number;
  line_id?: string | null;    // line this sink belongs to; null => auto-resolve by connectivity
}

export interface OperatorPool {
  id: string;
  name: string;
  element_type: "operator_pool";
  x: number;
  y: number;
  count: number;              // number of operators
  walking_speed: number;      // m/s (default 1.4)
}

/** Union of all element types that can be placed on the canvas */
export type CanvasElement = Source | Station | Buffer | Sink | OperatorPool;

// ═══════════════════════════════════════════════════════════════════════
// CONNECTIONS
// ═══════════════════════════════════════════════════════════════════════

export type TransportMode = "none" | "conveyor" | "manual" | "agv";

export interface Connection {
  line_ids?: string[];
  id: string;
  source_id: string;
  target_id: string;
  transport_time: number;     // seconds
  transport_mode: TransportMode;
  distance: number;           // meters
}

// ═══════════════════════════════════════════════════════════════════════
// LAYOUT
// ═══════════════════════════════════════════════════════════════════════

export interface FloorPlan {
  filename: string;
  data_url?: string;
}

export type SourceFeedMode = "original" | "demand";

export interface Layout {
  schema_version: number;
  sources: Source[];
  stations: Station[];
  buffers: Buffer[];
  sinks: Sink[];
  operator_pools: OperatorPool[];
  applied_operator_count?: number | null;
  replay_seed?: number | null;
  time_study_staffing?: {
    operation_records: number;
    observed_operator_ids: string[];
    crew_size_assumptions: number;
  } | null;
  source_feed_mode?: SourceFeedMode;
  connections: Connection[];
  lines?: LineInfo[];
  floor_plan?: FloorPlan;
}

// ═══════════════════════════════════════════════════════════════════════
// SIMULATION CONFIG & RESULTS
// ═══════════════════════════════════════════════════════════════════════

export interface SimulationConfig {
  duration_seconds: number;
  warmup_seconds: number;
  target_throughput?: number;
  takt_time?: number;
  total_operators?: number;
  operator_count?: number;    // supplied operators for the line/pool
}

export interface LineTimeShare {
  line_id: string;
  line_name: string;
  busy_pct: number;
  blocked_pct: number;
  starved_pct: number;
  down_pct: number;
  idle_pct: number;
  throughput: number;         // units of this line processed at the station
}

export interface StationMetrics {
  station_id: string;
  station_name: string;
  parallel_slots?: number;
  utilization: number;
  avg_queue_length: number;
  max_queue_length: number;
  throughput: number;
  avg_cycle_time: number;
  effective_cycle_time: number;
  blocked_pct: number;
  starved_pct: number;
  idle_pct: number;
  down_pct: number;           // % time down for machine breakdown/repair
  oee: number;
  is_bottleneck: boolean;
  overstaffed: boolean;       // Overstaffed_Signal
  operations: OperationMetrics[]; // per-operation breakdown for this station
  is_shared?: boolean;        // serves 2+ lines (Shared_Workstation)
  line_ids?: string[];        // lines this station serves
  line_shares?: LineTimeShare[]; // per-line split of time and output (empty when single-line)
  scrap_pct?: number;         // scrapped / all processed units * 100, one decimal
  setup_impact?: number;      // setup_time / effective_cycle_time ratio, capped 999.0, one-time setup as modeled
}

export interface OperationMetrics {
  name: string;
  avg_cycle_time: number;
  operators_required: number;
  is_slowest: boolean;        // the slowest operation on its station
}

export interface BufferMetrics {
  buffer_id: string;
  buffer_name: string;
  avg_level: number;
  max_level: number;
  capacity: number;
  overflow_count: number;
}

export interface OperatorMetrics {
  pool_id: string;
  pool_name: string;
  utilization: number;
  avg_wait_time: number;
  pending_requests?: number;
  peak_busy?: number;
  supplied: number;
  required: number;
  overstaffed: boolean;
}

export interface TransportMetrics {
  total_transport_time: number;
  total_value_added_time: number;
  transport_waste_pct: number;
  total_distance: number;
}

export interface LineBalanceMetrics {
  balance_efficiency: number;
  takt_time: number | null;
  fastest_station_cycle: number;
  slowest_station_cycle: number;
  cycle_time_spread: number;
}

export interface Recommendation {
  element_id: string;
  element_name: string;
  problem: string;
  severity: "high" | "medium" | "low";
  action: string;
  description: string;
  estimated_throughput_gain_pct?: number | null;
}

export interface PerLineResult {
  finished_units?: number;
  scrapped_units?: number;
  in_transit_wip?: number;
  finished_by_sink?: Record<string, number>;
  line_id: string;
  line_name: string;
  is_single_line?: boolean;   // true when this is the only line (no-regression read)
  throughput: number;
  avg_lead_time: number;
  wip_total: number;
  value_added_ratio: number;
  total_operators?: number;
  labor_utilization?: number;
  operators_needed?: number;  // per-line Operators_Needed at 0.1 resolution
  operators_supplied?: number; // per-line Supplied_Operators at 0.1 resolution
  stations: StationMetrics[]; // this line's stations; shared ones flagged is_shared
  buffers: BufferMetrics[];
  line_balance: LineBalanceMetrics;
  recommendations: Recommendation[];
  target_throughput?: number | null; // this line's effective target (own or global)
  takt_time?: number | null;
  throughput_gap_pct?: number | null;
  shared_station_ids?: string[];
}

export interface SimulationResult {
  throughput: number;
  source_raw_rates?: Record<string, number>;
  nominal_serial_rate?: number | null;
  avg_lead_time: number;
  wip_total: number;
  value_added_ratio: number;
  total_operators: number;
  labor_utilization: number;
  stations: StationMetrics[];
  buffers: BufferMetrics[];
  operators: OperatorMetrics[];
  transport: TransportMetrics;
  line_balance: LineBalanceMetrics;
  recommendations: Recommendation[];
  lines?: PerLineResult[];
  simulation_duration: number;
  random_seed?: number | null;
  in_transit_wip?: number;
  target_throughput: number | null;
  throughput_gap_pct: number | null;
}

// ═══════════════════════════════════════════════════════════════════════
// TIME STUDY IMPORT
// ═══════════════════════════════════════════════════════════════════════

export interface ImportReportEntry {
  kind: string; // "Fixed" | "Missing" | "Summary"
  message: string;
}

export interface TimeStudyImportResult {
  layout: Layout;
  report: ImportReportEntry[];
}

// ═══════════════════════════════════════════════════════════════════════
// LINE BALANCER
// ═══════════════════════════════════════════════════════════════════════

export interface WorkstationBalance {
  workstation_name: string;
  station_id: string;
  operation_names: string[];
  effective_cycle_time: number;
  pct_of_takt: number;
  over_takt: boolean;
}

export interface LineBalanceProposal {
  takt_time: number;
  workstations: WorkstationBalance[];
  assignment: Record<string, string[]>;  // station ID -> stable operation keys
  applicable: boolean;
  balance_efficiency: number;
  best_effort: boolean;                   // true when a fully balanced solution wasn't found
  message: string;
}

// ═══════════════════════════════════════════════════════════════════════
// SCENARIOS
// ═══════════════════════════════════════════════════════════════════════

export interface Scenario {
  id: string;
  timestamp: number;
  layout: Layout;
  result: SimulationResult;
}

// ═══════════════════════════════════════════════════════════════════════
// LAYOUT ACTIONS (for useReducer)
// ═══════════════════════════════════════════════════════════════════════

export type LayoutAction =
  | { type: "ADD_SOURCE"; source: Source }
  | { type: "ADD_STATION"; station: Station }
  | { type: "ADD_BUFFER"; buffer: Buffer }
  | { type: "ADD_SINK"; sink: Sink }
  | { type: "ADD_OPERATOR_POOL"; pool: OperatorPool }
  | { type: "MOVE_ELEMENT"; id: string; x: number; y: number }
  | { type: "UPDATE_ELEMENT"; id: string; updates: Partial<CanvasElement> }
  | { type: "DELETE_ELEMENT"; id: string }
  | { type: "ADD_OPERATION"; stationId: string; operation: Operation }
  | { type: "UPDATE_OPERATION"; stationId: string; index: number; updates: Partial<Operation> }
  | { type: "REORDER_OPERATION"; stationId: string; from: number; to: number }
  | { type: "REMOVE_OPERATION"; stationId: string; index: number }
  | { type: "MOVE_OPERATION"; fromStationId: string; toStationId: string; index: number }
  | { type: "APPLY_BALANCE"; assignment: Record<string, string[]>; expectedLayout: Layout }
  | { type: "IMPORT_TIME_STUDY"; layout: Layout }
  | { type: "ADD_CONNECTION"; connection: Connection }
  | { type: "UPDATE_CONNECTION"; id: string; updates: Partial<Connection> }
  | { type: "DELETE_CONNECTION"; id: string }
  | { type: "SET_FLOOR_PLAN"; floorPlan: FloorPlan }
  | { type: "SET_WORKFORCE"; count: number | null }
  | { type: "SET_REPLAY_SEED"; seed: number | null }
  | { type: "SET_SOURCE_FEED_MODE"; mode: SourceFeedMode }
  | { type: "REMOVE_FLOOR_PLAN" }
  | { type: "LOAD_LAYOUT" | "APPLY_OPTIMIZATION"; layout: Layout }
  | { type: "CLEAR" }
  | { type: "SAVE_SCENARIO"; result: SimulationResult }
  | { type: "DELETE_SCENARIO"; id: string }
  | { type: "ASSIGN_ELEMENT_LINES"; id: string; line_ids: string[] }
  | { type: "SET_ELEMENT_LINE"; id: string; line_id: string | null }
  | { type: "RENAME_LINE"; line_id: string; name: string }
  | { type: "SET_LINE_TARGET"; line_id: string; target_throughput?: number | null; takt_time?: number | null }
  | { type: "SET_SHARED_SCHEDULE"; station_id: string; schedule: "fcfs" | "round_robin" | "priority" };

// ═══════════════════════════════════════════════════════════════════════
// AUTO-OPTIMIZE
// ═══════════════════════════════════════════════════════════════════════
// These mirror the backend Pydantic models in routers/simulator.py and the
// OptimizeResult dataclass in optimization/service.py exactly, so the JSON
// crosses the boundary with no remapping.

/** One precedence edge: before must come no later than after. */
export interface PrecedenceRule {
  before: string;   // operation key that must come no later than...
  after: string;    // ...this operation key
}

/** Pin one operation to one station. */
export interface StationLock {
  operation: string;   // operation key
  station_id: string;  // pinned station
}

/** The user-editable constraints for an Auto-Optimize run. */
export interface OptimizeConstraints {
  precedence: PrecedenceRule[];                 // default empty => current order used
  locks: StationLock[];                         // default none
  operator_cap: number;                         // 1..999
  machine_cap: number;                          // 0..999
  per_station_machine_limit?: number | null;    // 0..999, optional
  allow_add_machines: boolean;
  manual_slot_limit?: number | null;
  max_average_wip?: number | null;
  max_average_lead_time?: number | null;
  operation_eligibility?: Record<string, string[]>;
  machine_relocation_groups?: Record<string, string>;
  operator_weight: number;                      // 0..1000
  machine_weight: number;                       // 0..1000
  utilization_ceiling: number;                  // 0.50..1.00 healthy load ceiling
}

/** One plain-language difference between the current and proposed layout. */
export interface ChangeListItem {
  kind: "operation_move" | "operator_delta" | "machine_delta" | "slot_delta" | "sequence_change";
  station_id: string;
  station_name: string;
  operation_name?: string | null;      // for operation_move
  from_station_id?: string | null;     // for operation_move
  from_station_name?: string | null;   // for operation_move
  delta?: number | null;               // signed, for operator_delta and machine_delta
  description: string;                 // plain-language line
}

/** The outcome vocabulary returned by the optimize endpoint. */
export type OptimizeStatus =
  | "optimal"
  | "feasible_timeout"
  | "infeasible"
  | "no_feasible_timeout"
  | "validation_failed"
  | "no_improvement";

/** The Auto-Optimize request: a layout, constraints, and a sim config. */
export interface OptimizeRequest {
  layout: Layout;
  constraints: OptimizeConstraints;
  config: SimulationConfig;
}

/** The Auto-Optimize response. */
export interface DemandCheck {
  scope: string;
  target_units_per_hour: number;
  current_units_per_hour: number;
  proposed_units_per_hour: number | null;
  max_shortfall_units_per_hour: number;
  attainment: "met" | "within_sample_resolution" | "shortfall";
}

export interface OptimizeResponse {
  status: OptimizeStatus;
  proposed_layout?: Layout | null;
  before_metrics?: SimulationResult | null;
  after_metrics?: SimulationResult | null;
  change_list: ChangeListItem[];
  optimality_gap_pct?: number | null;      // 0.00..100.00 for feasible_timeout
  binding_category?: "takt_capacity" | "operator_cap" | "machine_cap" | "locks" | null;
  verification?: "serial_milp" | "resource_search" | null;
  paired_runs?: number | null;
  demand_checks?: DemandCheck[];
  message: string;
}
