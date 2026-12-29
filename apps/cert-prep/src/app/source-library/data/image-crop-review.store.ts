import { computed, inject, Injectable, signal } from '@angular/core';
import { isCroppableImageFile } from '../domain';
import { SourceUploadQueueStore } from './source-upload-queue.store';

interface ImageCropReview {
  readonly files: readonly File[];
  /** The places of the images among the files. */
  readonly imageIndexes: readonly number[];
  readonly cursor: number;
  /** Decided when the files were chosen: the uploads can end before the review. */
  readonly append: boolean;
}

/** Shows the learner each chosen image before the files join the queue. */
@Injectable()
export class ImageCropReviewStore {
  private readonly uploads = inject(SourceUploadQueueStore);
  private readonly review = signal<ImageCropReview | null>(null);

  private readonly wanted = signal(false);

  /** Otherwise the files join the queue as they are. */
  readonly enabled = this.wanted.asReadonly();
  readonly image = computed(() => {
    const review = this.review();
    return review === null
      ? null
      : review.files[review.imageIndexes[review.cursor]];
  });
  /** The number of the image on screen, from 1. */
  readonly position = computed(() => {
    const review = this.review();
    return review === null ? 0 : review.cursor + 1;
  });
  readonly total = computed(() => this.review()?.imageIndexes.length ?? 0);

  setEnabled(enabled: boolean): void {
    this.wanted.set(enabled);
  }

  chooseFiles(files: readonly File[]): void {
    if (this.review() !== null) {
      return;
    }
    const append = this.uploads.shouldAppendNewSelection();
    const imageIndexes = this.enabled()
      ? files.flatMap((file, index) =>
          isCroppableImageFile(file) ? [index] : [],
        )
      : [];
    if (imageIndexes.length === 0) {
      this.uploads.chooseFiles(files, append);
      return;
    }
    this.review.set({ files: [...files], imageIndexes, cursor: 0, append });
  }

  /** Takes the cropped image in the place of the one on screen. */
  applyCrop(cropped: File): void {
    const review = this.review();
    if (review !== null) {
      const index = review.imageIndexes[review.cursor];
      this.advance({
        ...review,
        files: review.files.map((file, at) => (at === index ? cropped : file)),
      });
    }
  }

  keepOriginal(): void {
    const review = this.review();
    if (review !== null) {
      this.advance(review);
    }
  }

  private advance(review: ImageCropReview): void {
    const cursor = review.cursor + 1;
    if (cursor < review.imageIndexes.length) {
      this.review.set({ ...review, cursor });
      return;
    }
    this.review.set(null);
    this.uploads.chooseFiles(review.files, review.append);
  }
}
