import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Card, StatPill } from '../components/ui';

interface TelemetryBox {
  x: number;
  y: number;
  w: number;
  h: number;
  distM: number;
}

interface TelemetrySample {
  frame: number;
  t: number;
  egoState: 'CRUISING' | 'DECELERATING' | 'STOPPED';
  flowPx: number;
  laneConf: number;
  signal: 'RED' | 'GREEN' | 'SCANNING';
  leadBrake: boolean;
  vehCount: number;
  boxes: TelemetryBox[];
}

interface TimelineEvent {
  t: number;
  label: string;
  detail: string;
}

interface DashcamTelemetry {
  sourceName: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  duration: number;
  opencvVersion: string;
  events: TimelineEvent[];
  samples: TelemetrySample[];
}

type FeedMode = 'opencv' | 'raw';

const SPEEDS = [0.25, 0.5, 1, 2];

export function DashcamCVPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [telemetry, setTelemetry] = useState<DashcamTelemetry | null>(null);
  const [mode, setMode] = useState<FeedMode>('opencv');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    fetch('/dashcam/dashcam_telemetry.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: DashcamTelemetry | null) => {
        if (data) setTelemetry(data);
      })
      .catch(() => {});
  }, []);

  const fps = telemetry?.fps ?? 29.97;
  const duration = telemetry?.duration ?? 51.28;
  const totalFrames = telemetry?.totalFrames ?? 1537;
  const currentFrame = Math.min(totalFrames, Math.max(0, Math.round(currentTime * fps)));

  // Binary search nearest telemetry sample for current timestamp
  const activeSample = useMemo<TelemetrySample | null>(() => {
    const samples = telemetry?.samples;
    if (!samples || samples.length === 0) return null;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].t <= currentTime) lo = mid;
      else hi = mid - 1;
    }
    return samples[lo];
  }, [telemetry, currentTime]);

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(duration, t));
    setCurrentTime(clamped);
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const stepFrames = (delta: number) => {
    const v = videoRef.current;
    if (v && !v.paused) {
      v.pause();
      setPlaying(false);
    }
    seekTo(currentTime + delta / fps);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.playbackRate = speed;
      v.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const switchMode = (next: FeedMode) => {
    if (next === mode) return;
    const v = videoRef.current;
    const wasPlaying = v ? !v.paused : false;
    const savedT = v ? v.currentTime : currentTime;
    setMode(next);
    requestAnimationFrame(() => {
      const el = videoRef.current;
      if (!el) return;
      el.onloadedmetadata = () => {
        el.currentTime = savedT;
        el.playbackRate = speed;
        if (wasPlaying) {
          el.play().then(() => setPlaying(true)).catch(() => {});
        }
      };
    });
  };

  const changeSpeed = (s: number) => {
    setSpeed(s);
    if (videoRef.current) {
      videoRef.current.playbackRate = s;
    }
  };

  const egoColor =
    activeSample?.egoState === 'CRUISING'
      ? '#10b981'
      : activeSample?.egoState === 'DECELERATING'
        ? '#f59e0b'
        : '#ef4444';

  const sigColor =
    activeSample?.signal === 'GREEN'
      ? '#10b981'
      : activeSample?.signal === 'RED'
        ? '#ef4444'
        : '#64748b';

  // SVG chart polyline for optical flow
  const flowChart = useMemo(() => {
    const samples = telemetry?.samples ?? [];
    if (samples.length < 2) return { path: '', maxFlow: 2 };
    const maxFlow = Math.max(2, ...samples.map((s) => s.flowPx));
    const W = 400;
    const H = 90;
    const pts = samples.map((s) => {
      const x = (s.t / duration) * W;
      const y = H - (s.flowPx / maxFlow) * (H - 12) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return { path: pts.join(' '), maxFlow };
  }, [telemetry, duration]);

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-txt-main">Dashcam OpenCV Perception</h1>
          <p className="text-sm text-muted">
            Real-world 1,537-frame urban intersection clip processed frame-by-frame with OpenCV (Canny/Hough lanes, Farneback optical flow, MOG2 vehicles &amp; HSV signal detection)
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-stroke bg-panel p-1">
          <button
            type="button"
            onClick={() => switchMode('opencv')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === 'opencv' ? 'bg-neon/15 text-neon' : 'text-txt-dim hover:text-txt-main'
            }`}
          >
            OpenCV Perception
          </button>
          <button
            type="button"
            onClick={() => switchMode('raw')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === 'raw' ? 'bg-neon/15 text-neon' : 'text-txt-dim hover:text-txt-main'
            }`}
          >
            Original Raw
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatPill
          label="Frame Index"
          value={`${currentFrame} / ${totalFrames}`}
          color="#2563eb"
        />
        <StatPill
          label="Ego Motion"
          value={activeSample?.egoState ?? '—'}
          unit={activeSample ? `${activeSample.flowPx.toFixed(2)} px` : undefined}
          color={egoColor}
        />
        <StatPill
          label="Traffic Signal"
          value={activeSample?.signal ?? '—'}
          color={sigColor}
        />
        <StatPill
          label="MOG2 Vehicles"
          value={activeSample?.vehCount ?? 0}
          unit={activeSample?.leadBrake && (activeSample?.vehCount ?? 0) > 0 ? 'BRAKE ON' : 'CLEAR'}
          color={activeSample?.leadBrake && (activeSample?.vehCount ?? 0) > 0 ? '#ef4444' : '#10b981'}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <Card
          title={mode === 'opencv' ? 'OpenCV Annotated Feed · 1280×720' : 'Original Dashcam Feed · 1280×720'}
          right={
            <Badge color={playing ? '#10b981' : '#64748b'} dot>
              {playing ? 'playing' : 'paused'} · {currentTime.toFixed(2)}s
            </Badge>
          }
        >
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-lg border border-stroke bg-black">
              <video
                ref={videoRef}
                src={mode === 'opencv' ? '/dashcam/dashcam_opencv.mp4' : '/dashcam/dashcam_raw.mp4'}
                className="aspect-video w-full object-contain"
                playsInline
                preload="auto"
                onTimeUpdate={() => {
                  if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                }}
                onEnded={() => setPlaying(false)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            </div>

            {/* Frame-by-frame scrubber */}
            <div className="space-y-2 rounded-lg border border-stroke bg-panel-2/60 p-3">
              <input
                type="range"
                min={0}
                max={duration}
                step={1 / fps}
                value={currentTime}
                onChange={(e) => seekTo(parseFloat(e.target.value))}
                aria-label="Frame scrubber"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="rounded-md bg-neon px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrames(-1)}
                    className="rounded-md border border-stroke bg-panel px-2.5 py-1.5 font-mono text-xs text-txt-main hover:bg-panel-2"
                    title="Step backward 1 frame"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrames(1)}
                    className="rounded-md border border-stroke bg-panel px-2.5 py-1.5 font-mono text-xs text-txt-main hover:bg-panel-2"
                    title="Step forward 1 frame"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime - 1)}
                    className="rounded-md border border-stroke bg-panel px-2.5 py-1.5 font-mono text-xs text-txt-dim hover:text-txt-main"
                  >
                    -1s
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime + 1)}
                    className="rounded-md border border-stroke bg-panel px-2.5 py-1.5 font-mono text-xs text-txt-dim hover:text-txt-main"
                  >
                    +1s
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <span className="mr-1 text-[11px] uppercase tracking-wider text-muted">Speed</span>
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => changeSpeed(s)}
                      className={`rounded px-2 py-1 font-mono text-xs transition-colors ${
                        speed === s
                          ? 'bg-neon/15 font-semibold text-neon'
                          : 'text-txt-dim hover:bg-panel hover:text-txt-main'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Event bookmarks */}
            {telemetry?.events && (
              <div className="flex flex-wrap gap-1.5">
                {telemetry.events.map((ev) => {
                  const active = Math.abs(currentTime - ev.t) < 1.2;
                  return (
                    <button
                      key={ev.t}
                      type="button"
                      onClick={() => seekTo(ev.t)}
                      title={ev.detail}
                      className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                        active
                          ? 'border-neon/40 bg-neon/10 font-semibold text-neon'
                          : 'border-stroke bg-panel-2/50 text-txt-dim hover:border-neon/30 hover:text-txt-main'
                      }`}
                    >
                      <span className="font-mono">{ev.t.toFixed(1)}s</span> · {ev.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Live Frame Telemetry">
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-stroke bg-panel-2/60 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-muted">Lane Corridor Conf</div>
                  <div className="mt-1 font-mono text-base font-bold text-txt-main">
                    {activeSample ? `${Math.round(activeSample.laneConf * 100)}%` : '—'}
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stroke">
                    <div
                      className="h-full rounded-full bg-neon transition-all"
                      style={{ width: `${Math.round((activeSample?.laneConf ?? 0) * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-stroke bg-panel-2/60 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-muted">Lead Brake Lights</div>
                  <div
                    className="mt-1 font-mono text-base font-bold"
                    style={{ color: activeSample?.leadBrake ? '#ef4444' : '#10b981' }}
                  >
                    {activeSample ? (activeSample.leadBrake ? 'ENGAGED' : 'CLEAR') : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">Center-lane HSV red ROI</div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Active Moving Vehicle Contours ({activeSample?.boxes.length ?? 0})
                </div>
                {activeSample && activeSample.boxes.length > 0 ? (
                  <div className="space-y-1">
                    {activeSample.boxes.map((b, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded border border-stroke bg-panel-2/50 px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <span className="text-txt-main">VEH #{idx + 1}</span>
                        <span className="text-muted">
                          box ({(b.x * 100).toFixed(0)}%, {(b.y * 100).toFixed(0)}%)
                        </span>
                        <span className="font-semibold text-neon">~{b.distM.toFixed(0)} m</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded border border-stroke bg-panel-2/40 px-3 py-2 text-muted">
                    No moving foreground contours above threshold at this frame.
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card title="Optical Flow Profile (51.3s)">
            <div className="space-y-2">
              <svg viewBox="0 0 400 94" className="h-24 w-full overflow-visible rounded bg-panel-2/60 p-1">
                <line x1="0" y1="68" x2="400" y2="68" stroke="currentColor" className="text-stroke" strokeDasharray="3 3" />
                {flowChart.path && (
                  <polyline
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    points={flowChart.path}
                  />
                )}
                <line
                  x1={(currentTime / duration) * 400}
                  y1={0}
                  x2={(currentTime / duration) * 400}
                  y2={94}
                  stroke="#10b981"
                  strokeWidth="1.5"
                />
              </svg>
              <div className="flex items-center justify-between font-mono text-[11px] text-muted">
                <span>0.0s (Cruising)</span>
                <span>~10s (Queue Stop)</span>
                <span>50.5s (Signal Green)</span>
              </div>
            </div>
          </Card>

          <Card title="OpenCV Pipeline Diagnostics">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted">Source Clip</span>
                <span className="font-mono text-txt-main">{telemetry?.sourceName ?? '13588904_3840_2160_30fps.mp4'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">OpenCV Runtime</span>
                <span className="font-mono text-txt-main">cv2 {telemetry?.opencvVersion ?? '5.0.0'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Stream Normalization</span>
                <span className="font-mono text-txt-main">1280×720 · {fps} fps · faststart H.264</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Detectors</span>
                <span className="font-mono text-txt-main">Canny+Hough · Farneback · MOG2 · HSV</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
