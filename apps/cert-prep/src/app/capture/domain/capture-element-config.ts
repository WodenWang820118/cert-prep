import type { CaptureWorkbenchConfig } from '@gx-capture/capture-workbench-ui';
import type { Language } from '../../core/domain';
import type { CaptureTexts } from './capture.texts';

/** How Cert Prep embeds the Capture Workbench element, in the app's language. */
export function captureElementConfig(
  language: Language,
  labels: CaptureTexts['review'],
): CaptureWorkbenchConfig {
  return {
    locale: language === 'en' ? 'en' : 'zh-TW',
    enabledSources: ['pdf', 'image'],
    structuringMode: 'host',
    outputMode: 'json',
    multiple: false,
    showRuntimeSetup: false,
    hostStructuringOwner: 'component',
    hostManagedHandshake: true,
    reviewBeforeCommit: true,
    reviewEditable: true,
    labels,
    width: '100%',
    height: 'min(620px, 70vh)',
    density: 'comfortable',
  };
}
