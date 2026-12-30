'use client';

import { useEffect, useRef } from 'react';
import {
  consumeListScroll,
  disableBrowserScrollRestoration,
  hasPendingListScrollForCurrentPath,
  listScrollKey,
  peekListScroll,
} from '@/lib/list-scroll-restore';

/**
 * Restore the exact saved document offset after the list pages have rendered.
 */
export function useRestoreListScroll(ready: boolean) {
  const doneRef = useRef(false);

  useEffect(() => {
    disableBrowserScrollRestoration();
  }, []);

  useEffect(() => {
    if (!ready || doneRef.current) return;
    if (!hasPendingListScrollForCurrentPath()) return;

    const saved = peekListScroll(listScrollKey());
    if (!saved) return;

    let cancelled = false;
    let attempts = 0;
    let stableFrames = 0;
    let timeoutId: number | null = null;
    let frameId = 0;
    let userInteracted = false;

    const cancelRestore = () => {
      userInteracted = true;
    };
    const finish = () => {
      if (doneRef.current || cancelled) return;
      doneRef.current = true;
      consumeListScroll(saved.path);
      window.removeEventListener('wheel', cancelRestore);
      window.removeEventListener('touchstart', cancelRestore);
      window.removeEventListener('pointerdown', cancelRestore);
      window.removeEventListener('keydown', cancelRestore);
    };

    const wait = () => {
      timeoutId = window.setTimeout(tick, 50);
    };

    const tick = () => {
      if (cancelled || doneRef.current || userInteracted) {
        finish();
        return;
      }

      attempts += 1;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const target = Math.min(saved.y, maxScroll);

      if (target < saved.y && attempts < 30) {
        wait();
        return;
      }

      window.scrollTo({ top: target, left: 0, behavior: 'auto' });
      frameId = requestAnimationFrame(() => {
        if (cancelled || userInteracted) {
          finish();
          return;
        }

        const currentMaxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        const currentTarget = Math.min(saved.y, currentMaxScroll);
        if (Math.abs(window.scrollY - currentTarget) <= 1) {
          stableFrames += 1;
          if (stableFrames >= 2) {
            finish();
            return;
          }
        } else {
          stableFrames = 0;
        }

        if (currentTarget < saved.y && attempts >= 30) {
          finish();
          return;
        }

        frameId = requestAnimationFrame(tick);
      });
    };

    window.addEventListener('wheel', cancelRestore, { passive: true });
    window.addEventListener('touchstart', cancelRestore, { passive: true });
    window.addEventListener('pointerdown', cancelRestore, { passive: true });
    window.addEventListener('keydown', cancelRestore);
    frameId = requestAnimationFrame(() => {
      frameId = requestAnimationFrame(tick);
    });

    return () => {
      cancelled = true;
      if (timeoutId != null) window.clearTimeout(timeoutId);
      cancelAnimationFrame(frameId);
      window.removeEventListener('wheel', cancelRestore);
      window.removeEventListener('touchstart', cancelRestore);
      window.removeEventListener('pointerdown', cancelRestore);
      window.removeEventListener('keydown', cancelRestore);
    };
  }, [ready]);
}
