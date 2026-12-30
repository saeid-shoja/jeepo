'use client';

import { useEffect } from 'react';
import { disableBrowserScrollRestoration } from '@/lib/list-scroll-restore';
import { useAuthStore } from '@/stores/auth-store';
import { useCategoriesStore } from '@/stores/categories-store';

/** Runs once on app mount to hydrate auth and load categories */
export function StoreInitializer() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const fetchCategories = useCategoriesStore((s) => s.fetch);

  useEffect(() => {
    // Set once for the whole app: lists restore their own scroll position on
    // back navigation, so the browser must not also snap the page to the top.
    disableBrowserScrollRestoration();
    void hydrate();
    void fetchCategories();
  }, [hydrate, fetchCategories]);

  return null;
}
