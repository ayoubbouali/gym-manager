import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { PortalAuthService } from './portal-auth.service';
import { PortalShell } from './portal-shell';

/** Member session with a chosen password; a staff session has none and goes to the member login. */
export const portalGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const me = await inject(PortalAuthService).ensureLoaded();
  if (!me) return router.parseUrl('/connexion');
  if (me.mustChangePassword) return router.parseUrl('/espace/mot-de-passe');
  return true;
};

export const portalPasswordGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const me = await inject(PortalAuthService).ensureLoaded();
  return me ? true : router.parseUrl('/connexion');
};

export const PORTAL_ROUTES: Routes = [
  {
    path: 'mot-de-passe',
    canActivate: [portalPasswordGuard],
    loadComponent: () => import('./pages/password').then((m) => m.PortalPasswordPage),
    title: 'Mon mot de passe',
  },
  {
    path: '',
    component: PortalShell,
    canActivate: [portalGuard],
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home').then((m) => m.PortalHomePage), title: 'Espace adhérent' },
      { path: 'abonnements', loadComponent: () => import('./pages/subscriptions').then((m) => m.PortalSubscriptionsPage), title: 'Mes abonnements' },
      { path: 'carte', loadComponent: () => import('./pages/card').then((m) => m.PortalCardPage), title: 'Ma carte de membre' },
      { path: 'planning', loadComponent: () => import('./pages/planning').then((m) => m.PortalPlanningPage), title: 'Mon planning' },
      { path: 'activites', loadComponent: () => import('./pages/activities').then((m) => m.PortalActivitiesPage), title: 'Activités' },
      { path: 'profil', loadComponent: () => import('./pages/profile').then((m) => m.PortalProfilePage), title: 'Mon profil' },
      { path: '**', redirectTo: '' },
    ],
  },
];
