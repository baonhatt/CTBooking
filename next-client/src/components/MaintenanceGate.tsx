'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MaintenanceScreen } from '@/components/MaintenanceScreen';
import { MAINTENANCE_EVENT, MAINTENANCE_RECHECK_MS, fetchSiteMaintenance } from '@/lib/maintenance';

/*
 * Shows the maintenance screen instead of the page while the customer site is under maintenance (C11). It asks
 * GET /api/maintenance when the site loads, and also switches as soon as any API reply says "maintenance" (the
 * MAINTENANCE_EVENT, fired by lib/api/http.ts and the payment status check). On the screen it asks again every minute
 * and reloads the page when the site is open again, so the customer lands back where they were.
 */

// The payment page: a customer there may have transferred already
const PAYMENT_PAGE = '/qr-payment';

export function MaintenanceGate({ children }: React.PropsWithChildren) {
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  const [checking, setChecking] = useState(false);

  // On load: the API says whether the site is closed (no answer = carry on, the page shows its own errors)
  useEffect(() => {
    let isCancelled = false;
    fetchSiteMaintenance().then((underMaintenance) => {
      if (!isCancelled && underMaintenance) setClosed(true);
    });
    const close = () => setClosed(true);
    window.addEventListener(MAINTENANCE_EVENT, close);
    return () => {
      isCancelled = true;
      window.removeEventListener(MAINTENANCE_EVENT, close);
    };
  }, []);

  // While closed: ask again now ("Thử lại") or every minute; open again with a reload
  const recheck = useCallback(async () => {
    setChecking(true);
    const underMaintenance = await fetchSiteMaintenance();
    setChecking(false);
    if (underMaintenance === false) window.location.reload();
  }, []);

  useEffect(() => {
    if (!closed) return;
    const timer = setInterval(recheck, MAINTENANCE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [closed, recheck]);

  if (!closed) return <>{children}</>;
  // The address bar, not the route: on a page rewritten to /maintenance (src/middleware.ts) it is still the customer's page
  const openedPath = typeof window !== 'undefined' ? window.location.pathname : pathname || '';
  return <MaintenanceScreen onRetry={recheck} checking={checking} paymentInProgress={openedPath.startsWith(PAYMENT_PAGE)} />;
}
