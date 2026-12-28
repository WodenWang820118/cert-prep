import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectTexts, type WrongAnswerRead } from '../../../core/domain';
import { PRACTICE_TEXTS } from '../../domain';
import { ReviewDisplayService } from '../../data';
import { OperationStore } from '../../../core/data';
import { ReviewRetryNavigationService } from '../../data';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { WrongAnswerRetryStore } from '../../data';
import type {
  AnswerPatternView,
  WrongAnswerSummaryMetric,
  RepeatedMissView,
  WeakAreaView,
  WrongAnswerCluster,
  WrongAnswerRepeatedMiss,
} from '../../domain';
import {
  AppIconComponent,
  ButtonComponent,
  PageHeadComponent,
} from '../../../core/ui';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmEmpty } from '@spartan-ng/helm/empty';

@Component({
  selector: 'app-wrong-answer-summary',
  imports: [RouterLink, AppIconComponent, ButtonComponent, PageHeadComponent, HlmBadge, HlmEmpty],
  templateUrl: './wrong-answer-summary.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './wrong-answer-summary.component.css',
})
export class WrongAnswerSummaryComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly projects = inject(ProjectStore);
  protected readonly review = inject(WrongAnswerRetryStore);
  protected readonly sourceImport = inject(SourceImportStore);
  private readonly display = inject(ReviewDisplayService);
  private readonly retryNavigation = inject(ReviewRetryNavigationService);

  protected readonly busyActions = ['review', 'session'] as const;

  protected readonly metrics = computed<WrongAnswerSummaryMetric[]>(() => {
    const summary = this.review.summary();
    const texts = this.texts().summaryPage;
    return [
      {
        id: 'current-wrong',
        label: texts.currentWrong,
        value: String(summary?.current_wrong_count ?? 0),
      },
      {
        id: 'cleared',
        label: texts.cleared,
        value: String(summary?.cleared_count ?? 0),
      },
      {
        id: 'repeated-misses',
        label: texts.repeatedMisses,
        value: String(summary?.repeated_misses.length ?? 0),
      },
      {
        id: 'weak-areas',
        label: texts.weakAreas,
        value: String(summary?.clusters.length ?? 0),
      },
      {
        id: 'last-wrong',
        label: texts.lastWrong,
        value: this.display.reviewDateLabel(summary?.last_wrong_date ?? null),
      },
    ];
  });

  protected readonly weakAreas = computed<WeakAreaView[]>(() => {
    const summary = this.review.summary();
    if (summary === null) {
      return [];
    }

    return [...summary.clusters]
      .sort((left, right) => this.compareClusters(left, right))
      .map((cluster) => {
        const attemptIds = this.currentWrongAnswersForCluster(cluster).map(
          (wrongAnswer) => wrongAnswer.attempt_id,
        );
        return {
          key: this.clusterKey(cluster.source_id, cluster.citation_page),
          sourceLabel: this.display.requiredSourceLabel(
            this.sourceImport.sources(),
            cluster.source_id,
          ),
          pageLabel: this.display.pageLabel(cluster.citation_page),
          currentWrongCount: cluster.current_wrong_count,
          clearedCount: cluster.cleared_count,
          lastWrongLabel: this.display.reviewDateLabel(cluster.last_wrong_at),
          attemptIds,
        };
      });
  });

  protected readonly repeatedMisses = computed<RepeatedMissView[]>(() =>
    [...(this.review.summary()?.repeated_misses ?? [])]
      .sort(
        (left, right) =>
          right.miss_count - left.miss_count ||
          right.last_wrong_at.localeCompare(left.last_wrong_at),
      )
      .map((miss) => ({
        questionId: miss.question_id,
        question: miss.question,
        sourceLabel: this.display.requiredSourceLabel(
          this.sourceImport.sources(),
          miss.source_id,
        ),
        citationLabel: this.display.citationLabel(miss),
        sourceExcerpt: miss.source_excerpt,
        missCount: miss.miss_count,
        lastWrongLabel: this.display.reviewDateLabel(miss.last_wrong_at),
        attemptIds: this.currentWrongAnswersForQuestion(miss).map(
          (wrongAnswer) => wrongAnswer.attempt_id,
        ),
      })),
  );

  protected readonly answerPatterns = computed<AnswerPatternView[]>(() => {
    const patterns = new Map<string, AnswerPatternView>();
    for (const wrongAnswer of this.review.wrongAnswers()) {
      const { selected_answer: selected, correct_answer: correct } = wrongAnswer;
      const key = JSON.stringify([selected, correct]);
      const current = patterns.get(key);
      patterns.set(key, {
        key,
        selectedAnswer: selected || this.texts().summaryPage.blankAnswer,
        correctAnswer: correct ?? this.texts().notSet,
        count: (current?.count ?? 0) + 1,
        samples: [...(current?.samples ?? []), wrongAnswer.question].slice(0, 3),
      });
    }

    return [...patterns.values()].sort(
      (left, right) =>
        right.count - left.count || left.key.localeCompare(right.key),
    );
  });

  protected readonly hasSummaryData = computed(
    () =>
      this.review.wrongAnswers().length > 0 ||
      (this.review.summary()?.cleared_count ?? 0) > 0 ||
      this.weakAreas().length > 0 ||
      this.repeatedMisses().length > 0,
  );

  protected refresh(): void {
    this.review.refresh();
  }

  protected retryAttemptIds(attemptIds: readonly string[]): void {
    this.retryNavigation.start(attemptIds).subscribe();
  }

  protected retryLabel(attemptIds: readonly string[]): string {
    return this.texts().summaryPage.retryQuestions(attemptIds.length);
  }

  private currentWrongAnswersForCluster(
    cluster: WrongAnswerCluster,
  ): WrongAnswerRead[] {
    return this.review
      .wrongAnswers()
      .filter(
        (wrongAnswer) =>
          wrongAnswer.source_id === cluster.source_id &&
          wrongAnswer.citation_page === cluster.citation_page,
      );
  }

  private currentWrongAnswersForQuestion(
    miss: WrongAnswerRepeatedMiss,
  ): WrongAnswerRead[] {
    return this.review
      .wrongAnswers()
      .filter((wrongAnswer) => wrongAnswer.question_id === miss.question_id);
  }

  private compareClusters(
    left: WrongAnswerCluster,
    right: WrongAnswerCluster,
  ): number {
    return (
      right.current_wrong_count - left.current_wrong_count ||
      right.cleared_count - left.cleared_count ||
      (right.last_wrong_at ?? '').localeCompare(left.last_wrong_at ?? '') ||
      this.clusterKey(left.source_id, left.citation_page).localeCompare(
        this.clusterKey(right.source_id, right.citation_page),
      )
    );
  }

  private clusterKey(
    sourceId: string | null,
    citationPage: number | null,
  ): string {
    return `${sourceId ?? 'no-source'}:${citationPage ?? 'no-page'}`;
  }

}
