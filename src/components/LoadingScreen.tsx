export function LoadingScreen() {
  return (
    <main className="min-h-screen w-full bg-light-surface dark:bg-dark-surface flex flex-col items-center justify-center px-4 md:px-6 py-8">
      <div className="flex flex-col items-center text-center gap-4">
        <div className="flex items-center justify-center gap-2.5 md:gap-4">
          <svg
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="ApexStudy logo"
            className="w-12 h-12 md:w-[60px] md:h-[60px] shrink-0"
          >
            <path d="M32 8L54 52H42.5L32 30.5L21.5 52H10L32 8Z" className="fill-light-primary dark:fill-dark-primary" />
            <path d="M32 39L38 45.5L32 52L26 45.5L32 39Z" fill="#C87D32" />
          </svg>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface dark:text-dark-on-surface tracking-tight">
            Apex<span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">Study</span>
          </h1>
        </div>

        <div className="w-36 md:w-40 flex flex-col items-center gap-2 pt-3 md:pt-4" role="status" aria-label="Loading ApexStudy">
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
