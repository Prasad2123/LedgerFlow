import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LedgerFlowLogo } from '../components/ui/Logo';
import { useAuth } from '../providers/AuthProvider';
import { usePageSeo } from '../utils/seo';

export function ProtectedRoute({
  children,
  permission,
  allowWithoutOrg = false,
  requireSuperAdmin = false,
}: {
  children: React.ReactNode;
  permission?: string;
  allowWithoutOrg?: boolean;
  requireSuperAdmin?: boolean;
}) {
  const { isLoading, isAuthenticated, isSuperAdmin, serviceUnavailable, data, hasPermission } = useAuth();
  const location = useLocation();
  usePageSeo({ title: 'LedgerFlow', noindex: true });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface-bg flex flex-col items-center justify-center gap-3">
        <LedgerFlowLogo size="lg" showText subtitle="Loading workspace..." />
      </div>
    );
  }

  if (serviceUnavailable) {
    return <Navigate to="/503" replace />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireSuperAdmin) {
    if (!isSuperAdmin) {
      return <Navigate to="/403" replace />;
    }
    return <>{children}</>;
  }

  if (isSuperAdmin) {
    return <Navigate to="/admin" replace />;
  }

  if (data?.user?.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (!allowWithoutOrg && data?.requiresOnboarding) {
    return <Navigate to="/onboarding" replace />;
  }

  if (permission && !hasPermission(permission)) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}
