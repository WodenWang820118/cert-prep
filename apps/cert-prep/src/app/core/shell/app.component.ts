import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { Subscription } from 'rxjs';
import {
  RuntimeConsentDialogsComponent,
  RuntimeUpdateNoticeComponent,
} from '../../runtime/feature';
import { ProjectCreateFormComponent } from '../../projects/feature';
import { BACKEND_READINESS_POLL_LIMIT } from './app.constants';
import { CAPTURE_PATH, SETTINGS_PATH } from './app-routes.constants';
import { LanguageStore, OperationStore } from '../data';
import { ProjectStore } from '../../projects/data';
import { DesktopRuntimeStore } from '../../runtime/data';
import { TopBarComponent } from './top-bar.component';
import { WorkspaceFacade } from './workspace.facade';
import { CORE_TEXTS, injectTexts, LAST_PROJECT_STORAGE_KEY } from '../domain';
import { AppIconComponent, ButtonComponent, PageHeadComponent } from '../ui';
import { HlmEmpty } from '@spartan-ng/helm/empty';

/** What the main area holds: the page of the address, or what it waits for. */
type MainArea =
  | 'page'
  | 'service-missing'
  | 'projects-loading'
  | 'projects-failed'
  | 'first-project';

@Component({
  imports: [TopBarComponent, ProjectCreateFormComponent, RuntimeConsentDialogsComponent, RuntimeUpdateNoticeComponent, RouterLink, RouterOutlet, AppIconComponent, ButtonComponent, PageHeadComponent, HlmEmpty],
  selector: 'app-root',
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class App implements OnInit, OnDestroy {
  protected readonly texts = injectTexts(CORE_TEXTS);
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly operations = inject(OperationStore);
  protected readonly projects = inject(ProjectStore);
  protected readonly settingsPath = SETTINGS_PATH;
  /** Not for what is answered at once: the strip would only move the page. */
  protected readonly showsWorking = computed(() => {
    const busy = this.operations.busy();
    return busy !== null && busy !== 'attempt' && busy !== 'answer-look';
  });
  private readonly currentPath = signal('');
  private readonly router = inject(Router);
  private readonly workspace = inject(WorkspaceFacade);
  private readonly startupProjectId = this.readLastProjectId();
  private hasAttemptedInitialStartupLoad = false;
  private lastObservedBackendReady: boolean | null = null;
  private readonly hasAppliedStartupProjectSelection = signal(false);
  private readonly loadingStartupState = signal(false);
  private backendReadinessPollAttempts = 0;
  private backendReadinessPollTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly routerEventsSubscription: Subscription;

  protected readonly mainArea = computed<MainArea>(() => {
    const path = this.currentPath();
    if (path === SETTINGS_PATH) return 'page';
    if (!this.desktopRuntime.isBackendReady()) {
      return path === CAPTURE_PATH ? 'page' : 'service-missing';
    }
    if (this.projects.selectedProject() !== null) return 'page';
    const status = this.projects.projectsResource.status();
    if (status === 'error') return 'projects-failed';
    return ['resolved', 'local'].includes(status) &&
      this.projects.projects().length === 0
      ? 'first-project'
      : 'projects-loading';
  });

  constructor() {
    // Shows the saved language, or the system's, from the first page on.
    inject(LanguageStore);
    this.currentPath.set(this.urlPath(this.router.url));
    this.routerEventsSubscription = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.currentPath.set(this.urlPath(event.urlAfterRedirects));
      }
    });

    effect(() => {
      const selectedProjectId = this.projects.selectedProjectId();
      const backendReady = this.desktopRuntime.isBackendReady();
      const backendStateLoaded = this.workspace.hasLoadedBackendState();
      const backendBecameReady =
        this.lastObservedBackendReady === false && backendReady;
      this.lastObservedBackendReady = backendReady;

      if (
        this.hasAppliedStartupProjectSelection() &&
        selectedProjectId !== null
      ) {
        this.writeLastProjectId(selectedProjectId);
      }

      if (
        !this.hasAttemptedInitialStartupLoad ||
        (this.desktopRuntime.isDesktop() && !backendBecameReady) ||
        !backendReady ||
        backendStateLoaded ||
        this.loadingStartupState()
      ) {
        return;
      }

      queueMicrotask(() => {
        this.loadStartupState();
      });
    });

    effect(() => {
      const backendStateLoaded = this.workspace.hasLoadedBackendState();
      const projectStatus = this.projects.projectsResource.status();
      if (
        !backendStateLoaded ||
        this.loadingStartupState() ||
        this.hasAppliedStartupProjectSelection() ||
        !['resolved', 'local'].includes(projectStatus)
      ) {
        return;
      }

      queueMicrotask(() => {
        this.applyStartupProjectSelection();
      });
    });
  }

  ngOnInit(): void {
    this.desktopRuntime.watchRuntimeUpdate();
    this.loadStartupState();
    this.hasAttemptedInitialStartupLoad = true;
    this.scheduleBackendReadinessPoll();
  }

  /** The facade resets and reloads every context. */
  protected selectProject(projectId: string): void {
    this.workspace.selectProject(projectId);
  }

  /** The form that had the focus gives way to the page the learner came for. */
  protected openNewProject(projectId: string, main: HTMLElement): void {
    this.selectProject(projectId);
    main.focus();
  }

  ngOnDestroy(): void {
    this.routerEventsSubscription.unsubscribe();
    this.clearBackendReadinessPollTimer();
  }

  private loadStartupState(): void {
    if (this.loadingStartupState()) {
      return;
    }

    this.loadingStartupState.set(true);
    if (!this.workspace.hasLoadedBackendState()) {
      this.hasAppliedStartupProjectSelection.set(false);
    }
    this.workspace.loadStartupState();
    this.applyStartupProjectSelection();
    this.loadingStartupState.set(false);
  }

  /**
   * The native shell starts an already-installed backend off the UI thread so
   * the first paint remains responsive. Poll only the installed/starting
   * states until that handoff is visible to Angular, then the readiness effect
   * loads the workspace once.
   */
  private scheduleBackendReadinessPoll(): void {
    if (
      this.backendReadinessPollTimer !== null ||
      !this.desktopRuntime.isDesktop() ||
      this.workspace.hasLoadedBackendState() ||
      this.backendReadinessPollAttempts >= BACKEND_READINESS_POLL_LIMIT
    ) {
      return;
    }

    this.backendReadinessPollTimer = setTimeout(() => {
      this.backendReadinessPollTimer = null;
      if (
        this.workspace.hasLoadedBackendState() ||
        this.desktopRuntime.isBackendReady()
      ) {
        return;
      }

      const status = this.desktopRuntime.status();
      // After an app update the host first reinstalls the backend as a
      // startup job (`python_runtime_installing`); keep polling through it.
      const retry =
        status.available ||
        this.desktopRuntime.isInstallActive() ||
        this.desktopRuntime.isRuntimeUpdateApplying() ||
        status.unavailableReason === 'python_runtime_installing' ||
        status.status === 'starting';
      if (retry) {
        this.backendReadinessPollAttempts += 1;
        this.desktopRuntime.load().subscribe();
        this.scheduleBackendReadinessPoll();
      }
    }, 500);
  }

  private clearBackendReadinessPollTimer(): void {
    if (this.backendReadinessPollTimer !== null) {
      clearTimeout(this.backendReadinessPollTimer);
      this.backendReadinessPollTimer = null;
    }
  }

  private applyStartupProjectSelection(): void {
    if (!this.workspace.hasLoadedBackendState()) {
      return;
    }

    const projects = this.projects.projects();
    if (projects.length === 0) {
      if (
        !['resolved', 'local'].includes(this.projects.projectsResource.status())
      ) {
        return;
      }
      this.hasAppliedStartupProjectSelection.set(true);
      return;
    }

    const targetProjectId =
      this.startupProjectId !== null &&
      projects.some((project) => project.id === this.startupProjectId)
        ? this.startupProjectId
        : projects[0].id;

    if (this.projects.selectedProjectId() !== targetProjectId) {
      this.workspace.selectProject(targetProjectId);
    } else {
      this.operations.status.set('Project loaded');
    }

    this.writeLastProjectId(targetProjectId);
    this.hasAppliedStartupProjectSelection.set(true);
  }

  private readLastProjectId(): string | null {
    const value = this.projectStorage()
      ?.getItem(LAST_PROJECT_STORAGE_KEY)
      ?.trim();
    return value === undefined || value.length === 0 ? null : value;
  }

  private writeLastProjectId(projectId: string): void {
    try {
      this.projectStorage()?.setItem(LAST_PROJECT_STORAGE_KEY, projectId);
    } catch (error) {
      console.warn('Unable to persist the last selected project.', error);
      // Storage persistence is a convenience; startup should continue without it.
    }
  }

  private projectStorage(): Storage | null {
    const windowRef = globalThis as typeof globalThis & { window?: Window };
    if (typeof windowRef.window === 'undefined') {
      return null;
    }

    try {
      return windowRef.window.localStorage;
    } catch {
      return null;
    }
  }

  private urlPath(url: string): string {
    return url.split(/[?#]/, 1)[0];
  }
}
