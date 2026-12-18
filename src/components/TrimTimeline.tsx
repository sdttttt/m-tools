import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/** Shortest selectable clip, in seconds. */
export const MIN_TRIM_SPAN = 0.1;

/** Formats seconds as mm:ss.s, video-editor style. */
export function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const minutes = Math.floor(s / 60);
  const rest = s - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(1).padStart(4, "0")}`;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

type DragMode = "start" | "end" | "move";

export type TrimTimelineProps = {
  /** Filmstrip frames as image URLs; may be empty while loading. */
  frames: string[];
  /** Full clip length in seconds. */
  duration: number;
  start: number;
  end: number;
  loading?: boolean;
  disabled?: boolean;
  onChange: (start: number, end: number) => void;
};

/**
 * Trim bar shaped like a video editor's timeline: a filmstrip of the clip
 * with draggable handles that pick the preserved range. Handles and the
 * selection respond to the mouse, touch and arrow keys (shift = 1s).
 * Controlled by the parent: start/end flow in via props and edits flow
 * back through onChange.
 */
export function TrimTimeline(props: TrimTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const percent = (sec: number) =>
    props.duration > 0 ? clamp(sec / props.duration, 0, 1) * 100 : 0;
  const startPct = percent(props.start);
  const endPct = percent(props.end);
  const span = Math.max(0, props.end - props.start);

  function beginDrag(mode: DragMode, event: ReactPointerEvent<HTMLElement>) {
    const el = trackRef.current;
    if (props.disabled || !el || props.duration <= 0) return;
    event.preventDefault();
    if (mode !== "move") (event.currentTarget as HTMLElement).focus();
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;

    const secPerPx = props.duration / rect.width;
    const x0 = event.clientX;
    const start0 = props.start;
    const end0 = props.end;

    const onMove = (ev: PointerEvent) => {
      const delta = (ev.clientX - x0) * secPerPx;
      if (mode === "start") {
        props.onChange(clamp(roundTenth(start0 + delta), 0, end0 - MIN_TRIM_SPAN), end0);
      } else if (mode === "end") {
        props.onChange(
          start0,
          clamp(roundTenth(end0 + delta), start0 + MIN_TRIM_SPAN, props.duration),
        );
      } else {
        const width = end0 - start0;
        const next = clamp(roundTenth(start0 + delta), 0, props.duration - width);
        props.onChange(next, roundTenth(next + width));
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function nudge(edge: "start" | "end", delta: number) {
    if (props.disabled || props.duration <= 0) return;
    if (edge === "start") {
      props.onChange(clamp(props.start + delta, 0, props.end - MIN_TRIM_SPAN), props.end);
    } else {
      props.onChange(
        props.start,
        clamp(props.end + delta, props.start + MIN_TRIM_SPAN, props.duration),
      );
    }
  }

  const onHandleKeyDown = (edge: "start" | "end") => (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 1 : 0.1;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      nudge(edge, -step);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      nudge(edge, step);
    }
  };

  return (
    <div className="d-flex flex-column gap-2">
      <div className="d-flex align-items-baseline justify-content-between gap-3 small">
        <span className="text-body-secondary">拖动两端手柄截取片段</span>
        <span className="tnum text-body-secondary">
          {formatTimecode(props.start)} – {formatTimecode(props.end)} · 共 {formatTimecode(span)}
        </span>
      </div>
      <div
        ref={trackRef}
        className={`trim-track ${props.disabled ? "trim-dim" : ""}`}
      >
        <div className="position-absolute top-0 bottom-0 start-0 end-0 d-flex">
          {props.frames.length > 0 ? (
            props.frames.map((src, i) => (
              <img key={i} src={src} alt="" draggable={false} className="trim-frame" />
            ))
          ) : (
            <div className="flex-grow-1" />
          )}
        </div>

        {props.loading && props.frames.length === 0 && (
          <span className="position-absolute top-50 start-50 translate-middle small text-body-secondary">
            生成缩略图…
          </span>
        )}

        <div className="trim-shade start-0" style={{ width: `${startPct}%` }} />
        <div className="trim-shade end-0" style={{ width: `${100 - endPct}%` }} />

        <div
          className="trim-sel"
          style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
          onPointerDown={(event) => beginDrag("move", event)}
        >
          <div className="trim-sel-border" />
          <div className="trim-sel-line start-0" />
          <div className="trim-sel-line end-0" />
        </div>

        <button
          type="button"
          role="slider"
          aria-label="截取起点"
          aria-valuemin={0}
          aria-valuemax={props.duration}
          aria-valuenow={props.start}
          aria-valuetext={formatTimecode(props.start)}
          className="trim-handle"
          style={{ left: `${startPct}%` }}
          onPointerDown={(event) => beginDrag("start", event)}
          onKeyDown={onHandleKeyDown("start")}
        />
        <button
          type="button"
          role="slider"
          aria-label="截取终点"
          aria-valuemin={0}
          aria-valuemax={props.duration}
          aria-valuenow={props.end}
          aria-valuetext={formatTimecode(props.end)}
          className="trim-handle"
          style={{ right: `${100 - endPct}%` }}
          onPointerDown={(event) => beginDrag("end", event)}
          onKeyDown={onHandleKeyDown("end")}
        />
      </div>
    </div>
  );
}
