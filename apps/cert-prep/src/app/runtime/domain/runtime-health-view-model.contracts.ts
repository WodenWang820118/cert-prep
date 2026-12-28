import type { HealthResponse, LLMHealthRead } from '../../core/domain';
import type { LLMProviderSelectionRead } from './health-runtime.contracts';

/** How a status is drawn: `active` while work runs, `attention` when it needs the user. */
type RuntimeStatusTone = 'plain' | 'active' | 'attention';

/**
 * Status text and tone for one row of the runtime settings.
 */
export interface RuntimeStatusSectionView {
  readonly title: string;
  readonly statusLabel: string;
  readonly tone: RuntimeStatusTone;
  readonly detail: string;
}

export interface ProviderSelectionSummaryView {
  readonly preferenceLabel: string;
  readonly selectedLabel: string;
  readonly effectiveLabel: string;
  readonly selectionReason: string | null;
}

/**
 * Complete presentation model for the rows of the runtime settings.
 */
export interface RuntimeHealthViewModel {
  readonly providerSelection: ProviderSelectionSummaryView | null;
  readonly python: RuntimeStatusSectionView;
  readonly ollama: RuntimeStatusSectionView;
  readonly model: RuntimeStatusSectionView;
}

export interface RuntimeStatusView {
  readonly status: string;
  readonly detail: string;
  readonly running: boolean;
}

/**
 * Raw store state needed to derive labels, details, and status tones
 * without coupling the stores to UI copy.
 */
export interface RuntimeHealthViewState {
  readonly backendReady: boolean;
  readonly pythonRuntimeMissing: boolean;
  readonly pythonInstallActive: boolean;
  readonly desktopStatus: RuntimeStatusView;
  readonly desktopInstallation: Pick<RuntimeStatusView, 'status' | 'detail'> | null;
  readonly systemHealth: HealthResponse | null;
  readonly llmHealth: LLMHealthRead | null;
  readonly providerSelection: LLMProviderSelectionRead | null;
  readonly llmRuntimeMissing: boolean;
  readonly modelMissing: boolean;
  readonly configuredModelName: string;
  readonly effectiveModelName: string;
}
