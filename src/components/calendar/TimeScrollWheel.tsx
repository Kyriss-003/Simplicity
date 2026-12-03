import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Radius, Typography, surfaceTheme, type Theme } from '../../theme';

const ITEM_HEIGHT = 36;
const VISIBLE_COUNT = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_COUNT; // 180px
const PADDING_Y = ITEM_HEIGHT * 2; // 72px so index 0 and last index align with center
const LOOP_REPEAT_COUNT = 11;
const LOOP_MIDDLE_CYCLE = Math.floor(LOOP_REPEAT_COUNT / 2); // 5

interface WheelOption<T extends string | number> {
  value: T;
  label: string;
}

interface WheelColumnProps<T extends string | number> {
  options: readonly WheelOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  ink: ReturnType<typeof surfaceTheme>;
  theme: Theme;
  loop?: boolean;
  flex?: number;
}

function formatTimeLabel(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(total / 60);
  const hour12 = hours24 % 12 || 12;
  const suffix = hours24 < 12 ? 'AM' : 'PM';
  return `${String(hour12).padStart(2, '0')}:${String(total % 60).padStart(2, '0')} ${suffix}`;
}

const WHEEL_FRICTION = 0.0046; // exponential velocity decay (1/ms)
const SPRING_STIFFNESS = 0.00026; // critically-damped detent spring
const SPRING_DAMPING = 2 * Math.sqrt(SPRING_STIFFNESS);

function WheelColumn<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  ink,
  theme,
  loop = false,
  flex = 1,
}: WheelColumnProps<T>) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastCommittedRef = useRef<T>(value);

  const baseLen = options.length;
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const initialVirtualIndex = (loop ? LOOP_MIDDLE_CYCLE * baseLen : 0) + selectedIndex;

  const [scrollTop, setScrollTop] = useState(() => initialVirtualIndex * ITEM_HEIGHT);
  const [dragging, setDragging] = useState(false);

  const physicsRef = useRef<{
    pos: number;
    velocity: number; // px / ms
    mode: 'idle' | 'drag' | 'coast' | 'snap';
    snapTarget: number;
    rafId: number | null;
    lastTick: number;
  }>({
    pos: initialVirtualIndex * ITEM_HEIGHT,
    velocity: 0,
    mode: 'idle',
    snapTarget: initialVirtualIndex * ITEM_HEIGHT,
    rafId: null,
    lastTick: 0,
  });

  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startPos: number;
    moved: boolean;
    samples: Array<{ y: number; t: number }>;
  } | null>(null);

  const wheelSnapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const maxLinearPos = Math.max(0, (baseLen - 1) * ITEM_HEIGHT);
  const cyclePx = baseLen * ITEM_HEIGHT;

  const wrapLoopPos = (rawPos: number): { pos: number; shift: number } => {
    if (!loop || cyclePx <= 0) return { pos: rawPos, shift: 0 };
    const minBand = cyclePx * 2;
    const maxBand = cyclePx * (LOOP_REPEAT_COUNT - 2);
    let pos = rawPos;
    let shift = 0;
    if (pos < minBand || pos >= maxBand) {
      const middleTarget = LOOP_MIDDLE_CYCLE * cyclePx + (((pos % cyclePx) + cyclePx) % cyclePx);
      shift = middleTarget - pos;
      pos = middleTarget;
    }
    return { pos, shift };
  };

  const clampOrWrapPos = (rawPos: number): number => {
    if (loop) return wrapLoopPos(rawPos).pos;
    return Math.max(0, Math.min(maxLinearPos, rawPos));
  };

  const commitAtPos = (pos: number) => {
    const virtualIdx = Math.round(pos / ITEM_HEIGHT);
    const opts = optionsRef.current;
    const len = opts.length;
    if (len === 0) return;
    const baseIdx = loop ? ((virtualIdx % len) + len) % len : Math.max(0, Math.min(len - 1, virtualIdx));
    const next = opts[baseIdx];
    if (next && next.value !== lastCommittedRef.current) {
      lastCommittedRef.current = next.value;
      onChangeRef.current(next.value);
    }
  };

  const syncDomPos = (pos: number) => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = pos;
    setScrollTop(pos);
    commitAtPos(pos);
  };

  const stopPhysicsLoop = () => {
    const p = physicsRef.current;
    if (p.rafId !== null) {
      cancelAnimationFrame(p.rafId);
      p.rafId = null;
    }
  };

  const startPhysicsLoop = () => {
    const p = physicsRef.current;
    if (p.rafId !== null) return;
    p.lastTick = performance.now();

    const step = (now: number) => {
      const dt = Math.min(32, Math.max(4, now - p.lastTick));
      p.lastTick = now;

      if (p.mode === 'coast') {
        p.velocity *= Math.exp(-WHEEL_FRICTION * dt);
        p.pos += p.velocity * dt;

        if (loop) {
          const wrapped = wrapLoopPos(p.pos);
          p.pos = wrapped.pos;
        } else if (p.pos < 0 || p.pos > maxLinearPos) {
          // Soft rubber-band deceleration at edges
          p.pos = p.pos < 0 ? p.pos * 0.72 : maxLinearPos + (p.pos - maxLinearPos) * 0.72;
          p.velocity *= 0.45;
          if (Math.abs(p.velocity) < 0.12) {
            p.snapTarget = p.pos < 0 ? 0 : maxLinearPos;
            p.mode = 'snap';
          }
        }

        if (p.mode === 'coast' && Math.abs(p.velocity) < 0.065) {
          const projected = p.pos + p.velocity * 65;
          const rawTarget = Math.round(projected / ITEM_HEIGHT) * ITEM_HEIGHT;
          p.snapTarget = loop ? rawTarget : Math.max(0, Math.min(maxLinearPos, rawTarget));
          p.mode = 'snap';
        }

        syncDomPos(p.pos);
        p.rafId = requestAnimationFrame(step);
        return;
      }

      if (p.mode === 'snap') {
        const disp = p.pos - p.snapTarget;
        const accel = -SPRING_STIFFNESS * disp - SPRING_DAMPING * p.velocity;
        p.velocity += accel * dt;
        p.pos += p.velocity * dt;

        if (Math.abs(p.pos - p.snapTarget) < 0.28 && Math.abs(p.velocity) < 0.014) {
          const settled = clampOrWrapPos(p.snapTarget);
          p.pos = settled;
          p.velocity = 0;
          p.mode = 'idle';
          p.rafId = null;
          syncDomPos(settled);
          return;
        }

        syncDomPos(p.pos);
        p.rafId = requestAnimationFrame(step);
        return;
      }

      p.rafId = null;
    };

    p.rafId = requestAnimationFrame(step);
  };

  const snapToVirtualIndex = (virtualIdx: number) => {
    const p = physicsRef.current;
    let nextVirtual = virtualIdx;
    if (loop) {
      const wrapped = wrapLoopPos(p.pos);
      if (wrapped.shift !== 0) {
        p.pos = wrapped.pos;
        nextVirtual += Math.round(wrapped.shift / ITEM_HEIGHT);
      }
    }
    const maxIdx = renderedOptions.length - 1;
    const clamped = Math.max(0, Math.min(maxIdx, nextVirtual));
    p.snapTarget = clamped * ITEM_HEIGHT;
    p.mode = 'snap';
    startPhysicsLoop();
  };

  useLayoutEffect(() => {
    const target = ((loop ? LOOP_MIDDLE_CYCLE * baseLen : 0) + selectedIndex) * ITEM_HEIGHT;
    physicsRef.current.pos = target;
    physicsRef.current.snapTarget = target;
    physicsRef.current.velocity = 0;
    physicsRef.current.mode = 'idle';
    const el = scrollerRef.current;
    if (el) el.scrollTop = target;
    setScrollTop(target);
    lastCommittedRef.current = value;
  }, []);

  useEffect(() => {
    return () => {
      stopPhysicsLoop();
      if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (value === lastCommittedRef.current) return;
    const p = physicsRef.current;
    let targetVirtual = selectedIndex;
    if (loop) {
      const currentVirtual = Math.round(p.pos / ITEM_HEIGHT);
      const currentBase = ((currentVirtual % baseLen) + baseLen) % baseLen;
      let diff = selectedIndex - currentBase;
      if (diff > baseLen / 2) diff -= baseLen;
      if (diff < -baseLen / 2) diff += baseLen;
      targetVirtual = currentVirtual + diff;
    }

    const target = targetVirtual * ITEM_HEIGHT;
    lastCommittedRef.current = value;
    if (Math.abs(p.pos - target) > 1.5) {
      p.snapTarget = target;
      p.mode = 'snap';
      startPhysicsLoop();
    }
  }, [selectedIndex, value, loop, baseLen]);

  // Smooth kinetic mouse-wheel & trackpad handling
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (dragRef.current) return;

      const deltaUnit =
        e.deltaMode === 1 ? e.deltaY * 28 : e.deltaMode === 2 ? e.deltaY * WHEEL_HEIGHT : e.deltaY;
      if (!deltaUnit) return;

      const p = physicsRef.current;
      if (wheelSnapTimerRef.current) {
        clearTimeout(wheelSnapTimerRef.current);
        wheelSnapTimerRef.current = null;
      }

      if (Math.abs(deltaUnit) < 28) {
        // High-resolution trackpad micro-deltas: track immediately + carry light inertia
        let nextPos = p.pos + deltaUnit * 0.55;
        if (loop) {
          nextPos = wrapLoopPos(nextPos).pos;
        } else if (nextPos < 0) {
          nextPos = Math.max(-ITEM_HEIGHT * 0.65, nextPos * 0.35);
        } else if (nextPos > maxLinearPos) {
          nextPos = Math.min(maxLinearPos + ITEM_HEIGHT * 0.65, maxLinearPos + (nextPos - maxLinearPos) * 0.35);
        }
        p.pos = nextPos;
        p.velocity = Math.max(-2.6, Math.min(2.6, p.velocity * 0.55 + deltaUnit * 0.015));
        p.mode = 'coast';
        syncDomPos(p.pos);

        wheelSnapTimerRef.current = setTimeout(() => {
          if (physicsRef.current.mode === 'coast' && Math.abs(physicsRef.current.velocity) < 0.25) {
            const rawTarget = Math.round(physicsRef.current.pos / ITEM_HEIGHT) * ITEM_HEIGHT;
            physicsRef.current.snapTarget = loop ? rawTarget : Math.max(0, Math.min(maxLinearPos, rawTarget));
            physicsRef.current.mode = 'snap';
            startPhysicsLoop();
          }
        }, 70);
        startPhysicsLoop();
      } else {
        // Notched mouse wheel or flick: add kinetic velocity impulse
        const impulse = Math.sign(deltaUnit) * Math.min(1.45, Math.max(0.32, Math.abs(deltaUnit) * 0.0085));
        const sameDir = p.velocity === 0 || Math.sign(p.velocity) === Math.sign(impulse);
        p.velocity = sameDir
          ? Math.max(-3.0, Math.min(3.0, p.velocity * 0.72 + impulse))
          : impulse;
        p.mode = 'coast';
        startPhysicsLoop();
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [loop, maxLinearPos, cyclePx]);

  const renderedOptions = useMemo(() => {
    const cycles = loop ? LOOP_REPEAT_COUNT : 1;
    const items: Array<{ option: WheelOption<T>; virtualIndex: number; baseIndex: number }> = [];
    for (let c = 0; c < cycles; c += 1) {
      for (let i = 0; i < baseLen; i += 1) {
        items.push({
          option: options[i]!,
          virtualIndex: c * baseLen + i,
          baseIndex: i,
        });
      }
    }
    return items;
  }, [options, baseLen, loop]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopPhysicsLoop();
    if (wheelSnapTimerRef.current) {
      clearTimeout(wheelSnapTimerRef.current);
      wheelSnapTimerRef.current = null;
    }

    const p = physicsRef.current;
    if (loop) {
      const wrapped = wrapLoopPos(p.pos);
      if (wrapped.shift !== 0) {
        p.pos = wrapped.pos;
        syncDomPos(p.pos);
      }
    }
    p.velocity = 0;
    p.mode = 'drag';

    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startPos: p.pos,
      moved: false,
      samples: [{ y: e.clientY, t: performance.now() }],
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = scrollerRef.current;
    if (!drag || !el || drag.pointerId !== e.pointerId) return;

    const deltaY = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaY) > 4) {
      drag.moved = true;
      setDragging(true);
      try {
        el.setPointerCapture(drag.pointerId);
      } catch {
        // Ignore capture failures on synthetic/detached pointers
      }
    }

    const now = performance.now();
    drag.samples.push({ y: e.clientY, t: now });
    while (drag.samples.length > 6 && now - drag.samples[0]!.t > 95) {
      drag.samples.shift();
    }

    if (drag.moved) {
      let rawPos = drag.startPos - deltaY;
      if (loop) {
        const wrapped = wrapLoopPos(rawPos);
        if (wrapped.shift !== 0) {
          drag.startPos += wrapped.shift;
          rawPos = wrapped.pos;
        }
      } else {
        // Soft rubber-band stretch beyond edges
        if (rawPos < 0) rawPos *= 0.3;
        else if (rawPos > maxLinearPos) rawPos = maxLinearPos + (rawPos - maxLinearPos) * 0.3;
      }
      physicsRef.current.pos = rawPos;
      syncDomPos(rawPos);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = scrollerRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const wasDragged = drag.moved;
    if (wasDragged && el) {
      try {
        if (el.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    const now = performance.now();
    const samples = drag.samples.filter((s) => now - s.t <= 110);
    let releaseVelocity = 0;
    if (wasDragged && samples.length >= 2) {
      const first = samples[0]!;
      const last = samples[samples.length - 1]!;
      const dt = last.t - first.t;
      if (dt > 4 && now - last.t < 75) {
        releaseVelocity = Math.max(-3.4, Math.min(3.4, (first.y - last.y) / dt));
      }
    }

    dragRef.current = null;
    setDragging(false);

    if (wasDragged) {
      const p = physicsRef.current;
      if (Math.abs(releaseVelocity) >= 0.12) {
        p.velocity = releaseVelocity;
        p.mode = 'coast';
        startPhysicsLoop();
      } else {
        const rawTarget = Math.round(p.pos / ITEM_HEIGHT) * ITEM_HEIGHT;
        p.snapTarget = loop ? rawTarget : Math.max(0, Math.min(maxLinearPos, rawTarget));
        p.velocity = releaseVelocity;
        p.mode = 'snap';
        startPhysicsLoop();
      }
    } else {
      physicsRef.current.mode = 'idle';
    }
  };

  return (
    <div
      ref={scrollerRef}
      role="listbox"
      tabIndex={0}
      aria-label={ariaLabel}
      className="scroll-wheel-col"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={(e) => {
        const currentVirtual = Math.round(physicsRef.current.pos / ITEM_HEIGHT);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          snapToVirtualIndex(currentVirtual + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          snapToVirtualIndex(currentVirtual - 1);
        }
      }}
      style={{
        flex,
        height: WHEEL_HEIGHT,
        overflowY: 'auto',
        scrollSnapType: 'none',
        touchAction: 'none',
        paddingTop: PADDING_Y,
        paddingBottom: PADDING_Y,
        position: 'relative',
        cursor: dragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        maskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.65) 22%, black 38%, black 62%, rgba(0,0,0,0.65) 78%, transparent 100%)',
        WebkitMaskImage:
          'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.65) 22%, black 38%, black 62%, rgba(0,0,0,0.65) 78%, transparent 100%)',
      }}
    >
      {renderedOptions.map(({ option, virtualIndex }) => {
        const dist = (virtualIndex * ITEM_HEIGHT - scrollTop) / ITEM_HEIGHT;
        const absDist = Math.min(2.5, Math.abs(dist));
        const isCenter = absDist < 0.45;
        const scale = Math.max(0.8, 1 - absDist * 0.085);
        const opacity = Math.max(0.28, 1 - absDist * 0.3);
        const rotateX = Math.max(-42, Math.min(42, dist * -18));

        return (
          <button
            key={virtualIndex}
            type="button"
            role="option"
            aria-selected={isCenter && option.value === value}
            onClick={() => snapToVirtualIndex(virtualIndex)}
            style={{
              width: '100%',
              height: ITEM_HEIGHT,
              border: 'none',
              backgroundColor: 'transparent',
              padding: 0,
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: isCenter ? theme.accent : ink.text,
              opacity,
              transform: `perspective(240px) rotateX(${rotateX.toFixed(1)}deg) scale(${scale.toFixed(3)})`,
              transition: dragging ? 'none' : 'color 120ms ease',
              fontVariantNumeric: 'tabular-nums',
              ...(isCenter ? Typography.app.bodyStrong : Typography.app.body),
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const HOUR_OPTIONS: readonly WheelOption<number>[] = Array.from({ length: 12 }, (_, i) => {
  const h = i + 1;
  return { value: h, label: String(h).padStart(2, '0') };
});

const PERIOD_OPTIONS: readonly WheelOption<'AM' | 'PM'>[] = [
  { value: 'AM', label: 'AM' },
  { value: 'PM', label: 'PM' },
];

export function TimeScrollWheel({
  theme,
  minutes,
  onChange,
}: {
  theme: Theme;
  minutes: number;
  onChange: (nextMinutes: number) => void;
}) {
  const ink = surfaceTheme(theme);
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(total / 60);
  const period: 'AM' | 'PM' = hours24 < 12 ? 'AM' : 'PM';
  const hour12 = hours24 % 12 || 12;
  const minute = total % 60;

  const [extraMinute] = useState<number | null>(() => (minute % 5 !== 0 ? minute : null));

  const minuteOptions = useMemo<WheelOption<number>[]>(() => {
    const base = new Set<number>();
    for (let m = 0; m < 60; m += 5) base.add(m);
    if (extraMinute !== null) base.add(extraMinute);
    return Array.from(base)
      .sort((a, b) => a - b)
      .map((m) => ({ value: m, label: String(m).padStart(2, '0') }));
  }, [extraMinute]);

  const updateTime = (nextHour12: number, nextMinute: number, nextPeriod: 'AM' | 'PM') => {
    const h24 =
      nextPeriod === 'AM'
        ? nextHour12 === 12
          ? 0
          : nextHour12
        : nextHour12 === 12
          ? 12
          : nextHour12 + 12;
    onChange(h24 * 60 + nextMinute);
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        padding: '4px 8px',
        borderRadius: Radius.lg,
        backgroundColor: theme.background,
        border: `1px solid ${ink.border}`,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 8,
          right: 8,
          top: '50%',
          transform: 'translateY(-50%)',
          height: ITEM_HEIGHT,
          borderRadius: Radius.md,
          backgroundColor: ink.pillBg,
          border: `1px solid ${ink.border}`,
          pointerEvents: 'none',
        }}
      />

      <WheelColumn
        options={HOUR_OPTIONS}
        value={hour12}
        onChange={(h) => updateTime(h, minute, period)}
        ariaLabel="Start hour"
        ink={ink}
        theme={theme}
        loop
        flex={1}
      />

      <span
        aria-hidden="true"
        style={{
          ...Typography.app.bodyStrong,
          color: ink.textMuted,
          position: 'relative',
          zIndex: 1,
          paddingBottom: 1,
          pointerEvents: 'none',
        }}
      >
        :
      </span>

      <WheelColumn
        options={minuteOptions}
        value={minute}
        onChange={(m) => updateTime(hour12, m, period)}
        ariaLabel="Start minute"
        ink={ink}
        theme={theme}
        loop
        flex={1}
      />

      <div
        aria-hidden="true"
        style={{
          width: 1,
          height: ITEM_HEIGHT - 12,
          backgroundColor: ink.border,
          margin: '0 2px',
          position: 'relative',
          zIndex: 1,
          pointerEvents: 'none',
        }}
      />

      <WheelColumn
        options={PERIOD_OPTIONS}
        value={period}
        onChange={(p) => updateTime(hour12, minute, p)}
        ariaLabel="AM or PM"
        ink={ink}
        theme={theme}
        loop={false}
        flex={1}
      />
    </div>
  );
}

export function TimePickerPopup({
  theme,
  visible,
  title = 'Start time',
  minutes,
  onConfirm,
  onDismiss,
}: {
  theme: Theme;
  visible: boolean;
  title?: string;
  minutes: number;
  onConfirm: (nextMinutes: number) => void;
  onDismiss: () => void;
}) {
  const ink = surfaceTheme(theme);
  const [draftMinutes, setDraftMinutes] = useState(minutes);

  useEffect(() => {
    if (visible) setDraftMinutes(minutes);
  }, [visible, minutes]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onDismiss();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible, onDismiss]);

  if (!visible) return null;

  return createPortal(
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        backgroundColor: theme.scrim,
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Choose ${title.toLowerCase()}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 312,
          backgroundColor: theme.surface,
          border: `1px solid ${ink.border}`,
          borderRadius: Radius.modal,
          padding: 16,
          boxShadow: `0 16px 40px ${theme.shadow}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ ...Typography.app.cardHeader, color: ink.text }}>{title}</span>
            <span
              style={{
                ...Typography.app.captionStrong,
                color: theme.accent,
                backgroundColor: ink.pillBg,
                border: `1px solid ${ink.border}`,
                borderRadius: Radius.md,
                padding: '2px 8px',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatTimeLabel(draftMinutes)}
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close time picker"
            style={{
              width: 34,
              height: 34,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.textMuted,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <TimeScrollWheel
          theme={theme}
          minutes={draftMinutes}
          onChange={setDraftMinutes}
        />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            onClick={onDismiss}
            style={{
              height: 40,
              padding: '0 14px',
              borderRadius: Radius.lg,
              border: `1px solid ${ink.border}`,
              backgroundColor: 'transparent',
              color: ink.textMuted,
              cursor: 'pointer',
              ...Typography.app.bodyStrong,
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(draftMinutes);
              onDismiss();
            }}
            style={{
              height: 40,
              minWidth: 84,
              padding: '0 18px',
              borderRadius: Radius.lg,
              border: 'none',
              backgroundColor: theme.selectedFill,
              color: theme.selectedText,
              cursor: 'pointer',
              ...Typography.app.bodyStrong,
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

const LENGTH_PRESETS: readonly number[] = [15, 30, 45, 60, 90, 120, 1440];

export function LengthPickerPopup({
  theme,
  visible,
  duration,
  formatDuration,
  onSelect,
  onCustomEndTime,
  onDismiss,
}: {
  theme: Theme;
  visible: boolean;
  duration: number;
  formatDuration: (minutes: number) => string;
  onSelect: (minutes: number) => void;
  onCustomEndTime: () => void;
  onDismiss: () => void;
}) {
  const ink = surfaceTheme(theme);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onDismiss();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible, onDismiss]);

  if (!visible) return null;

  return createPortal(
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        backgroundColor: theme.scrim,
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose event length"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 300,
          backgroundColor: theme.surface,
          border: `1px solid ${ink.border}`,
          borderRadius: Radius.modal,
          padding: 16,
          boxShadow: `0 16px 40px ${theme.shadow}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ ...Typography.app.cardHeader, color: ink.text }}>Length</span>
            <span
              style={{
                ...Typography.app.captionStrong,
                color: theme.accent,
                backgroundColor: ink.pillBg,
                border: `1px solid ${ink.border}`,
                borderRadius: Radius.md,
                padding: '2px 8px',
              }}
            >
              {formatDuration(duration)}
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close length picker"
            style={{
              width: 34,
              height: 34,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.textMuted,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {LENGTH_PRESETS.map((opt) => {
            const active = duration === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onSelect(opt);
                  onDismiss();
                }}
                style={{
                  height: 42,
                  padding: '0 12px',
                  borderRadius: Radius.lg,
                  border: `1px solid ${active ? theme.accent : 'transparent'}`,
                  backgroundColor: active ? ink.pillBg : 'transparent',
                  color: active ? theme.accent : ink.text,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  ...(active ? Typography.app.bodyStrong : Typography.app.body),
                }}
              >
                <span>{opt === 1440 ? 'All day (24 hr)' : formatDuration(opt)}</span>
                {active ? (
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: Radius.full,
                      backgroundColor: theme.accent,
                    }}
                  />
                ) : null}
              </button>
            );
          })}

          <div style={{ height: 1, backgroundColor: ink.border, margin: '4px 0' }} />

          <button
            type="button"
            onClick={() => {
              onDismiss();
              onCustomEndTime();
            }}
            style={{
              height: 42,
              padding: '0 12px',
              borderRadius: Radius.lg,
              border: 'none',
              backgroundColor: ink.pillBg,
              color: ink.text,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              ...Typography.app.bodyStrong,
            }}
          >
            <span>Pick end time…</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
