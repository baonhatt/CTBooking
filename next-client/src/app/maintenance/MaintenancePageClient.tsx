'use client';
import { useCallback, useEffect, useState } from 'react';
import { MaintenanceScreen } from '@/components/MaintenanceScreen';
import { MAINTENANCE_RECHECK_MS, fetchSiteMaintenance } from '@/lib/maintenance';

/** The /maintenance address: the same screen; once the site is open it goes to the home page */
export function MaintenancePageClient() {
  const [checking, setChecking] = useState(false);

  const recheck = useCallback(async () => {
    setChecking(true);
    const underMaintenance = await fetchSiteMaintenance();
    setChecking(false);
    if (underMaintenance === false) window.location.assign('/');
  }, []);

  // Ask at once (a site that is open goes straight to the home page), then every minute
  useEffect(() => {
    void recheck();
    const timer = setInterval(recheck, MAINTENANCE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [recheck]);

  return <MaintenanceScreen onRetry={recheck} checking={checking} />;
}
