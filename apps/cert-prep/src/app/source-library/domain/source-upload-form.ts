import type { LanguageHint, SourceUploadItem } from './source-import.contracts';

/** What the service is sent for a chosen file. */
export function uploadForm(
  { file, allowSameFile }: SourceUploadItem,
  languageHint: LanguageHint,
): FormData {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('language_hint', languageHint);
  if (allowSameFile) {
    form.append('allow_same_file', 'true');
  }
  return form;
}
