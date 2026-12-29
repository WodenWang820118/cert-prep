import { isCroppableImageFile, isSupportedSourceFile } from './source-files';

describe('The files of sources', () => {
  it('recognizes supported image MIME types and extension hints', () => {
    expect(
      isCroppableImageFile(
        new File(['png'], 'capture.bin', { type: 'image/png' }),
      ),
    ).toBe(true);
    expect(isCroppableImageFile(new File(['jpeg'], 'capture.JPEG'))).toBe(true);
    expect(
      isCroppableImageFile(
        new File(['gif'], 'capture.gif', { type: 'image/gif' }),
      ),
    ).toBe(false);
    expect(
      isCroppableImageFile(
        new File(['pdf'], 'guide.pdf', { type: 'application/pdf' }),
      ),
    ).toBe(false);
  });

  it('takes a file for its type or for the end of its name', () => {
    expect(
      isSupportedSourceFile(new File([''], 'scan', { type: 'IMAGE/PNG' })),
    ).toBe(true);
    expect(isSupportedSourceFile(new File([''], 'Talk.M4A'))).toBe(true);
    expect(
      isSupportedSourceFile(
        new File([''], 'notes.txt', { type: 'text/plain' }),
      ),
    ).toBe(false);
  });
});
