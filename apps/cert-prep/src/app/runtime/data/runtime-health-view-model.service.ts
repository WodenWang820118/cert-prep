import { Injectable } from '@angular/core';
import { injectTexts } from '../../core/domain';
import {
  RUNTIME_TEXTS,
  type RuntimeHealthViewModel,
  type RuntimeHealthViewState,
  type RuntimeStatusSectionView,
} from '../domain';

@Injectable({ providedIn: 'root' })
export class RuntimeHealthViewModelService {
  private readonly texts = injectTexts(RUNTIME_TEXTS);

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
      preferenceLabel: selection.preference === 'auto' ? this.texts().provider.automatic : this.providerLabel(selection.preference),
      selectedLabel: `${this.providerLabel(selection.selected_provider)} / ${selection.configured_model}`,
      effectiveLabel: `${this.providerLabel(selection.effective_provider)} / ${selection.effective_model}`,
      selectionReason: this.texts().provider.reason(selection.selection_reason),
    };
  }

  private pythonSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    const { backend, states } = this.texts();
    const running = state.backendReady && state.systemHealth !== null;
    const status = state.desktopStatus.status;
    return {
      title: backend.title,
      statusLabel: running ? states.ready : backend.states[status] ?? status,
      tone: state.backendReady ? 'plain' : state.pythonRuntimeMissing ? 'attention' : state.pythonInstallActive ? 'active' : 'plain',
      detail: running
        ? backend.version(state.systemHealth?.python_version ?? '', state.systemHealth?.runtime_mode ?? '')
        : this.hostDetail(state),
    };
  }

  /** The installation says more than the runtime's state while there is one. */
  private hostDetail(state: RuntimeHealthViewState): string {
    const { status, detail } = state.desktopInstallation ?? state.desktopStatus;
    return this.texts().backend.details[status] ?? detail;
  }

  private ollamaSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    const { backend, engine, states } = this.texts();
    const title = this.providerLabel(state.providerSelection?.selected_provider ?? state.llmHealth?.provider);
    return {
      title,
      statusLabel: !state.backendReady ? states.waiting : state.llmRuntimeMissing ? states.missing : state.llmHealth === null ? states.unknown : state.llmHealth.available ? states.ready : states.offline,
      tone: state.backendReady && (state.llmRuntimeMissing || state.llmHealth?.available === false) ? 'attention' : 'plain',
      detail: !state.backendReady ? backend.waiting : this.healthText(state, null) ?? engine.statusUnavailable(title),
    };
  }

  private modelSection(state: RuntimeHealthViewState): RuntimeStatusSectionView {
    const { backend, engine, model, states } = this.texts();
    const cpu = state.llmHealth?.available === true && state.llmHealth.execution_mode === 'cpu';
    return {
      title: model.title,
      statusLabel: !state.backendReady || state.llmRuntimeMissing ? states.waiting : state.modelMissing ? states.missing : cpu ? states.cpu : state.llmHealth?.available ? states.ready : states.offline,
      tone: state.backendReady && !state.llmRuntimeMissing && (state.modelMissing || !state.llmHealth?.available) ? 'attention' : 'plain',
      detail: !state.backendReady
        ? backend.waiting
        : state.llmRuntimeMissing
          ? model.needsProvider(this.providerLabel(state.providerSelection?.selected_provider ?? state.llmHealth?.provider))
          : this.healthText(state, state.llmHealth?.execution_warning ?? null) ?? engine.statusUnavailable(state.configuredModelName),
    };
  }

  private healthText(state: RuntimeHealthViewState, warning: string | null): string | null {
    const health = state.llmHealth;
    return health === null
      ? null
      : this.texts().health({
          available: health.available,
          reason: health.unavailable_reason ?? null,
          detail: health.detail,
          warning,
        });
  }

  private providerLabel(value: string | null | undefined): string {
    const texts = this.texts().provider;
    const provider = value?.trim().toLowerCase();
    return provider === 'ollama' ? texts.ollama : provider === 'fake' ? texts.fake : texts.runtime;
  }
}
