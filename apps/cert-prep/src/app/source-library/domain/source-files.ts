import type { SourceLibraryTexts } from './source-library.texts';

export const SOURCE_FILE_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,application/pdf,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/mp4';
const SUPPORTED_SOURCE_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
]);
const SUPPORTED_SOURCE_FILE_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.mp3',
  '.wav',
  '.m4a',
] as const;
export const CROPPABLE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const CROPPABLE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export function isSupportedSourceFile(file: File): boolean {
  return hasFormat(
    file,
    SUPPORTED_SOURCE_MIME_TYPES,
    SUPPORTED_SOURCE_FILE_EXTENSIONS,
  );
}

export function unsupportedFilesText(
  { unnamedFile, unsupported }: SourceLibraryTexts['messages'],
  files: readonly File[],
): string {
  const names = files.map(({ name }) => name || unnamedFile);
  return unsupported(files.length, names.join(', '));
}

export function isCroppableImageFile(file: File): boolean {
  return hasFormat(file, CROPPABLE_MIME_TYPES, CROPPABLE_EXTENSIONS);
}

/** The name decides too: a system can leave the type of a file open. */
function hasFormat(
  file: File,
  mimeTypes: ReadonlySet<string>,
  extensions: readonly string[],
): boolean {
  const filename = file.name.toLowerCase();
  return (
    mimeTypes.has(file.type.trim().toLowerCase()) ||
    extensions.some((extension) => filename.endsWith(extension))
  );
}
