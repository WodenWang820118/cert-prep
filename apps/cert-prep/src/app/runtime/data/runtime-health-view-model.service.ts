import { Injectable } from '@angular/core';
import type {
  RuntimeHealthViewModel,
  RuntimeHealthViewState,
  RuntimeStatusSectionView,
} from '../domain';

@Injectable({ providedIn: 'root' })
export class RuntimeHealthViewModelService {
  create(state: RuntimeHealthViewState): RuntimeHealthViewModel {
    const python = this.pythonSection(state);
    const ollama = this.ollamaSection(state);
    const model = this.modelSection(state);
    return {
      providerSelection: this.providerSelectionSummary(state),
      python,
      ollama,
      model,
    };
  }

  private providerSelectionSummary(state: RuntimeHealthViewState): RuntimeHealthViewModel['providerSelection'] {
    const selection = state.providerSelection;
    if (selection === null) return null;
    return {
      preferenceLabel: this.providerLabel(selection.preference),
      selectedLabel: `${this.providerLabel(selection.selected_provider)} / ${selection.configured_model}`,
      effectiveLabel: `${this.providerLabel(selection.effective_provider)} / ${selection.effective_model}`,
      selectionReason: selection.selection_reason,
    };
  }

  private pythonSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    return {
      title: 'Python backend',
      statusLabel: state.backendReady && state.systemHealth !== null ? 'Ready' : state.desktopStatus.status,
      tone: state.backendReady ? 'plain' : state.pythonRuntimeMissing ? 'attention' : state.pythonInstallActive ? 'active' : 'plain',
      detail: state.backendReady && state.systemHealth !== null
        ? `Python ${state.systemHealth.python_version} / ${state.systemHealth.runtime_mode}`
        : state.desktopInstallDetail ?? state.desktopStatus.detail,
    };
  }

  private ollamaSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    const title = this.providerLabel(state.providerSelection?.selected_provider ?? state.llmHealth?.provider);
    return {
      title,
      statusLabel: !state.backendReady ? 'Waiting' : state.llmRuntimeMissing ? 'Missing' : state.llmHealth === null ? 'Unknown' : state.llmHealth.available ? 'Ready' : 'Offline',
      tone: state.backendReady && (state.llmRuntimeMissing || state.llmHealth?.available === false) ? 'attention' : 'plain',
      detail: !state.backendReady ? 'Waiting for Python backend runtime.' : state.llmHealth?.detail ?? `${title} status unavailable.`,
    };
  }

  private modelSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    const cpu = state.llmHealth?.available === true && state.llmHealth.execution_mode === 'cpu';
    return {
      title: 'Reasoning model',
      statusLabel: !state.backendReady || state.llmRuntimeMissing ? 'Waiting' : state.modelMissing ? 'Missing' : cpu ? 'CPU' : state.llmHealth?.available ? 'Ready' : 'Offline',
      tone: state.backendReady && !state.llmRuntimeMissing && (state.modelMissing || !state.llmHealth?.available) ? 'attention' : 'plain',
      detail: !state.backendReady
        ? 'Waiting for Python backend runtime.'
        : state.llmRuntimeMissing
          ? `Start or install ${this.providerLabel(state.providerSelection?.selected_provider ?? state.llmHealth?.provider)} before using the reasoning model.`
          : state.llmHealth?.execution_warning?.trim() || state.llmHealth?.detail || `${state.configuredModelName} status unavailable.`,
    };
  }

  private providerLabel(value: string | null | undefined): string {
    const provider = value?.trim().toLowerCase();
    return provider === 'ollama' ? 'Ollama' : provider === 'fake' ? 'Fake LLM' : 'LLM runtime';
  }
}
