import { TestBed } from '@angular/core/testing';
import {
  CURRENT_LANGUAGE,
  messageText,
  thrownErrorMessage,
} from '../../../core/domain';
import { SourceImageCropService } from './source-image-crop.service';

describe('SourceImageCropService', () => {
  let service: SourceImageCropService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SourceImageCropService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('recognizes supported image MIME types and extension hints', () => {
    expect(
      service.isCroppableImageFile(
        new File(['png'], 'capture.bin', { type: 'image/png' }),
      ),
    ).toBe(true);
    expect(service.isCroppableImageFile(new File(['jpeg'], 'capture.JPEG'))).toBe(true);
    expect(
      service.isCroppableImageFile(
        new File(['gif'], 'capture.gif', { type: 'image/gif' }),
      ),
    ).toBe(false);
    expect(
      service.isCroppableImageFile(
        new File(['pdf'], 'guide.pdf', { type: 'application/pdf' }),
      ),
    ).toBe(false);
  });

  it('clamps crop bounds to positive pixels inside the source image', () => {
    expect(
      service.clampImageCropRect({ x: 8, y: -5, width: 99, height: 0 }, 10, 6),
    ).toEqual({ x: 8, y: 0, width: 2, height: 1 });
    expect(service.isFullImageCrop({ x: 0, y: 0, width: 10, height: 6 }, 10, 6)).toBe(
      true,
    );
    expect(service.isFullImageCrop({ x: 1, y: 0, width: 9, height: 6 }, 10, 6)).toBe(
      false,
    );
  });

  it('adds a visible cropped suffix that matches the encoded type', () => {
    expect(service.croppedImageFilename('screen.PNG', 'image/png')).toBe(
      'screen-cropped.png',
    );
    expect(service.croppedImageFilename('photo.jpeg', 'image/jpeg')).toBe(
      'photo-cropped.jpg',
    );
    expect(service.croppedImageFilename('', 'image/webp')).toBe('image-cropped.webp');
  });

  it('draws the bounded source region and returns the encoded file', () => {
    const drawImage = vi.fn();
    const encodedBlob = new Blob(['encoded'], { type: 'image/jpeg' });
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage })),
      toBlob: vi.fn(
        (callback: BlobCallback, mimeType?: string, quality?: number) => {
          expect(mimeType).toBe('image/jpeg');
          expect(quality).toBe(0.92);
          callback(encodedBlob);
        },
      ),
    } as unknown as HTMLCanvasElement;
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    const image = {
      naturalWidth: 12,
      naturalHeight: 8,
    } as HTMLImageElement;
    let cropped: File | undefined;
    service.crop(
      new File(['source'], 'photo.jpeg', { type: 'image/jpeg' }),
      image,
      { x: 2, y: 1, width: 6, height: 4 },
    ).subscribe((value) => cropped = value);

    expect(canvas.width).toBe(6);
    expect(canvas.height).toBe(4);
    expect(drawImage).toHaveBeenCalledWith(image, 2, 1, 6, 4, 0, 0, 6, 4);
    expect(cropped?.name).toBe('photo-cropped.jpg');
    expect(cropped?.type).toBe('image/jpeg');
    expect(cropped?.size).toBe(encodedBlob.size);
  });

  it('rejects when the browser cannot encode the cropped canvas', () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage: vi.fn() })),
      toBlob: vi.fn((callback: BlobCallback) => callback(null)),
    } as unknown as HTMLCanvasElement;
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    let error: unknown;
    service.crop(
      new File(['source'], 'capture.png', { type: 'image/png' }),
      { naturalWidth: 4, naturalHeight: 4 } as HTMLImageElement,
      { x: 0, y: 0, width: 2, height: 2 },
    ).subscribe({ error: (reason: unknown) => error = reason });
    expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('could not be encoded') }));

    const kept = thrownErrorMessage(error, 'none');
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(messageText(kept)).toBe('無法儲存裁切後的圖片。');
  });
});
