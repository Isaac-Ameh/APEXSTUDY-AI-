import { useState } from 'react';
import { DiagramPayload } from '../types';
import { ExpandModal } from './CodeTraceBlocks';

export function DiagramCard({ diagram }: { diagram: DiagramPayload }) {
  const [expanded, setExpanded] = useState(false);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number | null>(null);

  if (!diagram || !Array.isArray(diagram.nodes) || diagram.nodes.length === 0) {
    return null;
  }

  const renderDiagramContent = () => (
    <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 items-center min-w-0">
      {diagram.topGroupLabel && (
        <div className="sm:col-span-3 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3 sm:p-4 flex flex-col gap-2 min-w-0">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {diagram.topGroupLabel}
          </span>
          {Array.isArray(diagram.topBlocks) && diagram.topBlocks.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {diagram.topBlocks.map((block, idx) => (
                <div
                  key={idx}
                  className={
                    idx === diagram.topBlocks.length - 1
                      ? 'rounded-sm bg-light-secondary-container px-3 py-2 text-center font-mono text-mono-sm text-light-on-secondary-container'
                      : 'rounded-sm bg-light-surface-variant dark:bg-dark-surface-variant px-3 py-2 text-center font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface'
                  }
                >
                  {block}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {diagram.nodes.length === 2 ? (
        <>
          <button
            type="button"
            onClick={() => setSelectedNodeIdx((prev) => (prev === 0 ? null : 0))}
            className={`sm:col-span-1 text-left rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border p-3.5 flex flex-col gap-1.5 transition-colors ${
              selectedNodeIdx === 0
                ? 'border-2 border-light-secondary dark:border-dark-secondary'
                : 'border-light-primary dark:border-dark-primary'
            }`}
          >
            <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
              {diagram.nodes[0].title}
            </span>
            {diagram.nodes[0].lines.map((line, i) => (
              <span
                key={i}
                className={`font-mono text-mono-sm ${
                  i === 0
                    ? 'text-light-on-surface dark:text-dark-on-surface'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                {line}
              </span>
            ))}
          </button>

          <div className="sm:col-span-1 flex flex-col items-center justify-center gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              sync_alt
            </span>
            <span className="font-body text-body-sm">Connected</span>
          </div>

          <button
            type="button"
            onClick={() => setSelectedNodeIdx((prev) => (prev === 1 ? null : 1))}
            className={`sm:col-span-1 text-left rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border p-3.5 flex flex-col gap-1.5 transition-colors ${
              selectedNodeIdx === 1
                ? 'border-2 border-light-secondary dark:border-dark-secondary'
                : 'border-light-primary dark:border-dark-primary'
            }`}
          >
            <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
              {diagram.nodes[1].title}
            </span>
            {diagram.nodes[1].lines.map((line, i) => (
              <span
                key={i}
                className={`font-mono text-mono-sm ${
                  i === 0
                    ? 'text-light-on-surface dark:text-dark-on-surface'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                {line}
              </span>
            ))}
          </button>
        </>
      ) : (
        diagram.nodes.map((node, idx) => (
          <button
            type="button"
            key={idx}
            onClick={() => setSelectedNodeIdx((prev) => (prev === idx ? null : idx))}
            className={`text-left rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border p-3.5 flex flex-col gap-1.5 transition-colors ${
              selectedNodeIdx === idx
                ? 'border-2 border-light-secondary dark:border-dark-secondary'
                : 'border-light-primary dark:border-dark-primary'
            }`}
          >
            <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
              {node.title}
            </span>
            {node.lines.map((line, i) => (
              <span
                key={i}
                className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                {line}
              </span>
            ))}
          </button>
        ))
      )}
    </div>
  );

  return (
    <>
      <figure className="my-3 md:my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
              {diagram.title}
            </span>
            {diagram.subtitle && (
              <span className="ml-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                · {diagram.subtitle}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container shrink-0"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              open_in_full
            </span>
            <span>Expand</span>
          </button>
        </div>

        {renderDiagramContent()}

        {diagram.caption && (
          <figcaption className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {diagram.caption}
          </figcaption>
        )}
      </figure>

      <ExpandModal
        open={expanded}
        title={diagram.title}
        subtitle={diagram.subtitle}
        onClose={() => setExpanded(false)}
      >
        <div className="flex flex-col gap-4">
          {renderDiagramContent()}
          {diagram.caption && (
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {diagram.caption}
            </p>
          )}
        </div>
      </ExpandModal>
    </>
  );
}
