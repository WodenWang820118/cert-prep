import { inject, Injectable } from '@angular/core';
import { OperationStore } from '../../core/data';
import { HealthStore } from '../../runtime/data';
import type { QuestionGenerationStrategy } from '../domain';

/** Offers to install what a request for questions could not find. */
@Injectable({ providedIn: 'root' })
export class MissingLanguageModelService {
  private readonly health = inject(HealthStore);
  private readonly operations = inject(OperationStore);

  offerInstallation(
    strategy: QuestionGenerationStrategy,
    providerUnavailable = false,
  ): void {
    if (
      strategy !== 'hybrid_reasoning' ||
      (!providerUnavailable &&
        this.operations.errorCode() !== 'provider_unavailable')
    ) {
      return;
    }

    this.health.load();

    if (this.health.canInstallOllama()) {
      this.health.openOllamaInstallConsent();
      return;
    }

    if (this.health.canDownloadModel()) {
      this.health.openModelDownloadConsent();
    }
  }
}
