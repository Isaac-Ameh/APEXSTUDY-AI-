import { ApexBrandLogo } from './ApexBrandLogo';

export function LoadingScreen() {
  return (
    <main className="min-h-screen w-full bg-light-surface dark:bg-dark-surface flex flex-col items-center justify-center px-4 md:px-6 py-8">
      <div className="flex flex-col items-center text-center gap-4">
        <h1>
          <ApexBrandLogo size="lg" />
        </h1>

        <div className="w-36 md:w-40 flex flex-col items-center gap-2 pt-3 md:pt-4" role="status" aria-label="Loading ApexStudy AI">
          <div className="w-full h-1 bg-light-surface-container-high dark:bg-dark-surface-container-high rounded-full overflow-hidden">
            <div className="w-2/3 h-full bg-light-primary dark:bg-dark-primary rounded-full animate-pulse" />
          </div>
          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Opening your studio
          </span>
        </div>
      </div>
    </main>
  );
}
