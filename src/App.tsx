/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  AppView,
  ExamAttempt,
  PreparedCourse,
  UserAccount,
  Workspace,
} from './types';
import {
  deleteStoredUser,
  getActiveUser,
  loadUserWorkspaces,
  saveUserWorkspaces,
  setActiveSessionUserId,
  updateStoredUser,
} from './lib/storage';
import { LoadingScreen } from './components/LoadingScreen';
import { AppHeader } from './components/AppHeader';
import { AuthView } from './views/AuthView';
import { HomeView } from './views/HomeView';
import { ExploreCoursesView } from './views/ExploreCoursesView';
import { CreateWorkspaceView } from './views/CreateWorkspaceView';
import { LearningWorkspaceView } from './views/LearningWorkspaceView';
import { ExamSetupView } from './views/ExamSetupView';
import { ExamActiveView } from './views/ExamActiveView';
import { ExamResultsView } from './views/ExamResultsView';
import { SettingsView } from './views/SettingsView';

export default function App() {
  const [view, setView] = useState<AppView>('loading');
  const [user, setUser] = useState<UserAccount | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [pendingRevisionPriorities, setPendingRevisionPriorities] = useState<string[] | null>(null);

  // Initial app bootstrap matching App_Loading_Screen -> active session or auth
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const active = getActiveUser();
      if (active) {
        setUser(active);
        setWorkspaces(loadUserWorkspaces(active.id));
        setView('home');
      } else {
        setView('auth');
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, []);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const isDark = user?.settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', Boolean(isDark));
  }, [user?.settings.theme]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const activeAttempt = useMemo(() => {
    if (!activeWorkspace || !activeAttemptId) return null;
    return activeWorkspace.examAttempts.find((a) => a.id === activeAttemptId) || null;
  }, [activeWorkspace, activeAttemptId]);

  const persistWorkspaces = (ownerId: string, next: Workspace[]) => {
    setWorkspaces(next);
    saveUserWorkspaces(ownerId, next);
  };

  const handleAuthenticated = (authedUser: UserAccount) => {
    setUser(authedUser);
    const loaded = loadUserWorkspaces(authedUser.id);
    setWorkspaces(loaded);
    setActiveWorkspaceId(null);
    setActiveAttemptId(null);
    setView('home');
  };

  const handleUpdateUser = (updated: UserAccount) => {
    setUser(updated);
    updateStoredUser(updated);
  };

  const handleSignOut = () => {
    setActiveSessionUserId(null);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setActiveAttemptId(null);
    setView('auth');
  };

  const handleDeleteAccount = () => {
    if (!user) return;
    deleteStoredUser(user.id);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setActiveAttemptId(null);
    setView('auth');
  };

  const handleUpdateWorkspace = (updated: Workspace) => {
    if (!user) return;
    const next = workspaces.map((w) => (w.id === updated.id ? updated : w));
    persistWorkspaces(user.id, next);
  };

  const handleDeleteWorkspace = (workspaceId: string) => {
    if (!user) return;
    const next = workspaces.filter((w) => w.id !== workspaceId);
    persistWorkspaces(user.id, next);
    if (activeWorkspaceId === workspaceId) {
      setActiveWorkspaceId(null);
      setView('workspaces');
    }
  };

  const handleOpenWorkspace = (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    const target = workspaces.find((w) => w.id === workspaceId);
    if (target && user) {
      const currentTopic = target.topics[target.currentTopicIndex] || target.topics[0];
      const nextSessionCount = (target.learningState?.sessionCount || 1) + 1;
      const updatedTarget: Workspace = {
        ...target,
        learningState: {
          conceptsTaught: target.learningState?.conceptsTaught || [],
          demonstratedUnderstanding: target.learningState?.demonstratedUnderstanding || [],
          misconceptions: target.learningState?.misconceptions || [],
          conceptsRequiringRevision: target.learningState?.conceptsRequiringRevision || [],
          lastSessionSummary: target.learningState?.lastSessionSummary,
          lastActiveTopicId: target.learningState?.lastActiveTopicId || currentTopic?.id,
          sessionCount: nextSessionCount,
          lastUpdatedAt: target.learningState?.lastUpdatedAt || target.updatedAt,
        },
      };
      const next = workspaces.map((w) => (w.id === workspaceId ? updatedTarget : w));
      persistWorkspaces(user.id, next);
    }
    const inProgress = target?.examAttempts.find((a) => a.status === 'in_progress');
    if (inProgress) {
      setActiveAttemptId(inProgress.id);
    }
    setPendingRevisionPriorities(null);
    setView('learning');
  };

  const handleOpenPreparedCourse = (course: PreparedCourse) => {
    if (!user) return;
    const existing = workspaces.find((w) => w.preparedCourseId === course.id);
    if (existing) {
      setActiveWorkspaceId(existing.id);
      setView('learning');
      return;
    }

    const firstTopic = course.topics[0];
    const newWs: Workspace = {
      id: `ws-${course.id}-${Date.now()}`,
      ownerId: user.id,
      title: `${course.code} — ${course.title}`,
      courseCode: course.code,
      institutionContext: course.institutionContext,
      sourceType: 'prepared',
      preparedCourseId: course.id,
      examStyle: course.examFormatLabel.toLowerCase().includes('theory') ? 'both' : 'both',
      statusBadge: 'Prepared course',
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      summaryPreview: `Prepared course ready. ${course.topics.length} curated topics to explore.`,
      outlineConfirmed: false,
      outlineOrigin: 'prepared',
      currentTopicIndex: 0,
      pendingCheckQuestions: [],
      learningState: {
        conceptsTaught: [],
        demonstratedUnderstanding: [],
        misconceptions: [],
        conceptsRequiringRevision: [],
        lastActiveTopicId: firstTopic?.id,
        sessionCount: 1,
        lastUpdatedAt: new Date().toISOString(),
      },
      materials: [
        {
          id: `mat-prep-${course.id}`,
          filename: `${course.code.replace(/\s+/g, '')}_Curated_Guide.md`,
          mimeType: 'text/markdown',
          sizeBytes: 38000,
          role: 'notes',
          status: 'extracted',
          label: `Prepared course · ${course.topics.length} topics`,
          extractedText: course.groundingNotes,
        },
      ],
      topics: course.topics.map((t, i) => ({
        id: t.id,
        order: i + 1,
        title: t.title,
        summary: t.summary,
        sourceRef: t.sourceRef,
        status: 'not_started',
      })),
      messages: [
        {
          id: `msg-prep-init-${Date.now()}`,
          role: 'tutor',
          kind: 'orientation',
          timestamp: new Date().toISOString(),
          topicId: firstTopic?.id,
          text: `Glad to have you in ${course.code}. Take a quick look at the topic sequence below—you can reorder or adjust anything in the outline, or jump straight into Topic 1 whenever you're ready.`,
        },
      ],
      examAttempts: [],
    };

    const next = [newWs, ...workspaces];
    persistWorkspaces(user.id, next);
    setActiveWorkspaceId(newWs.id);
    setView('learning');
  };

  const handleCreatedWorkspace = (newWs: Workspace) => {
    if (!user) return;
    const next = [newWs, ...workspaces];
    persistWorkspaces(user.id, next);
    setActiveWorkspaceId(newWs.id);
    setView('learning');
  };

  const handleStartExam = (attempt: ExamAttempt) => {
    if (!activeWorkspace) return;
    const updatedWs: Workspace = {
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      examAttempts: [...activeWorkspace.examAttempts, attempt],
    };
    handleUpdateWorkspace(updatedWs);
    setActiveAttemptId(attempt.id);
    setView('exam-active');
  };

  const handleSaveAttempt = (updatedAttempt: ExamAttempt) => {
    if (!activeWorkspace) return;
    const exists = activeWorkspace.examAttempts.some((a) => a.id === updatedAttempt.id);
    const nextAttempts = exists
      ? activeWorkspace.examAttempts.map((a) => (a.id === updatedAttempt.id ? updatedAttempt : a))
      : [...activeWorkspace.examAttempts, updatedAttempt];

    handleUpdateWorkspace({
      ...activeWorkspace,
      updatedAt: new Date().toISOString(),
      examAttempts: nextAttempts,
    });
  };

  const handleCompleteAttempt = (completed: ExamAttempt) => {
    if (!activeWorkspace) return;
    const nextAttempts = activeWorkspace.examAttempts.map((a) =>
      a.id === completed.id ? completed : a
    );
    handleUpdateWorkspace({
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      examAttempts: nextAttempts,
    });
    setActiveAttemptId(completed.id);
    setView('exam-results');
  };

  const handleStartTargetedRevision = async (attempt: ExamAttempt, priorities: string[]) => {
    if (!activeWorkspace) return;
    const updatedWs: Workspace = {
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      summaryPreview: `Targeted revision active: ${priorities[0] || 'priority topics'}.`,
      activeRevisionSession: {
        id: `rev-${Date.now()}`,
        sourceAttemptId: attempt.id,
        targetedTopics: priorities,
        startedAt: new Date().toISOString(),
        status: 'active',
      },
    };

    handleUpdateWorkspace(updatedWs);
    setPendingRevisionPriorities(priorities);
    setView('learning');
  };

  if (view === 'loading') {
    return <LoadingScreen />;
  }

  if (view === 'auth' || !user) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  const showSharedShellHeader =
    view === 'home' || view === 'workspaces' || view === 'explore' || view === 'settings';

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased selection:bg-light-surface-variant selection:text-light-on-surface">
      {showSharedShellHeader && (
        <AppHeader activeView={view} user={user} onNavigate={(next) => setView(next)} />
      )}

      {(view === 'home' || view === 'workspaces') && (
        <HomeView
          user={user}
          workspaces={workspaces}
          mode={view === 'workspaces' ? 'workspaces' : 'home'}
          onNavigate={(next) => setView(next)}
          onOpenWorkspace={handleOpenWorkspace}
          onOpenPreparedCourse={handleOpenPreparedCourse}
          onDeleteWorkspace={handleDeleteWorkspace}
        />
      )}

      {view === 'explore' && (
        <ExploreCoursesView workspaces={workspaces} onOpenCourse={handleOpenPreparedCourse} />
      )}

      {view === 'create-workspace' && (
        <CreateWorkspaceView
          ownerId={user.id}
          onCancel={() => setView('home')}
          onCreated={handleCreatedWorkspace}
        />
      )}

      {view === 'learning' && activeWorkspace && (
        <LearningWorkspaceView
          workspace={activeWorkspace}
          userSettings={user.settings}
          studentId={user.id}
          pendingRevisionPriorities={pendingRevisionPriorities}
          onConsumePendingRevision={() => setPendingRevisionPriorities(null)}
          onBack={() => setView('home')}
          onUpdateWorkspace={handleUpdateWorkspace}
          onOpenExamSetup={() => setView('exam-setup')}
        />
      )}

      {view === 'exam-setup' && activeWorkspace && (
        <ExamSetupView
          workspace={activeWorkspace}
          defaultFormat={user.settings.defaultExamFormat}
          onBack={() => setView('learning')}
          onStartExam={handleStartExam}
          onViewAttemptResults={(att) => {
            setActiveAttemptId(att.id);
            setView('exam-results');
          }}
        />
      )}

      {view === 'exam-active' && activeWorkspace && activeAttempt && (
        <ExamActiveView
          workspace={activeWorkspace}
          attempt={activeAttempt}
          userSettings={user.settings}
          onSaveAttempt={handleSaveAttempt}
          onCompleteAttempt={handleCompleteAttempt}
          onExitWithoutSubmit={() => setView('learning')}
        />
      )}

      {view === 'exam-results' && activeWorkspace && activeAttempt && (
        <ExamResultsView
          workspace={activeWorkspace}
          attempt={activeAttempt}
          onBackToWorkspace={() => setView('learning')}
          onUpdateAttempt={handleSaveAttempt}
          onStartTargetedRevision={handleStartTargetedRevision}
          onRetakeExam={() => setView('exam-setup')}
        />
      )}

      {view === 'settings' && (
        <SettingsView
          user={user}
          onUpdateUser={handleUpdateUser}
          onSignOut={handleSignOut}
          onDeleteAccount={handleDeleteAccount}
        />
      )}
    </div>
  );
}
