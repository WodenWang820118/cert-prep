import type {
  HealthResponse,
  LLMHealthRead,
} from '../domain';
export {
  appSource,
  appProject,
  editableAppQuestion,
  secondAppSource,
  secondAppProject,
} from './constants/app-fixtures.constants';

export function backendHealth(): HealthResponse {
  return {
    status: 'ok',
    app: 'cert-prep-backend',
    version: '0.1.0',
    python_version: '3.13.5',
    runtime_mode: 'source',
  };
}

export function availableLlmHealth(): LLMHealthRead {
  return {
    provider: 'fake',
    model: 'reasoner:7b',
    available: true,
    detail: 'deterministic local fake provider',
    unavailable_reason: null,
  };
}

export function buttonByText(
  root: ParentNode,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll('button')).find((button) =>
      button.textContent?.includes(text),
    ) ?? null
  );
}
