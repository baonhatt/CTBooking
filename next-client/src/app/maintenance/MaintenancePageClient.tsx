'use client';
import { useCallback, useEffect, useState } from 'react';
import { MaintenanceScreen } from '@/components/MaintenanceScreen';
import { MAINTENANCE_RECHECK_MS, fetchSiteMaintenance } from '@/lib/maintenance';

// The payment page: a customer there may have transferred already
const PAYMENT_PAGE = '/qr-payment';

/**
 * The maintenance screen, at its own address or in place of any page (src/middleware.ts rewrites to it and the
 * address bar keeps the page the customer opened). Once the site is open: back to that page, or home from /maintenance.
 */
export function MaintenancePageClient() {
  const [checking, setChecking] = useState(false);
  // Read after the first paint from the address bar (a rewrite keeps the customer's address there)
  const [openedPath, setOpenedPath] = useState('');
  useEffect(() => setOpenedPath(window.location.pathname), []);

  const recheck = useCallback(async () => {
    setChecking(true);
    const underMaintenance = await fetchSiteMaintenance();
    setChecking(false);
    if (underMaintenance !== false) return;
    if (window.location.pathname === '/maintenance') window.location.assign('/');
    else window.location.reload();
  }, []);

  // Ask at once (a site that is open goes straight to the home page), then every minute
  useEffect(() => {
    void recheck();
    const timer = setInterval(recheck, MAINTENANCE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [recheck]);

  return <MaintenanceScreen onRetry={recheck} checking={checking} paymentInProgress={openedPath.startsWith(PAYMENT_PAGE)} />;
}
