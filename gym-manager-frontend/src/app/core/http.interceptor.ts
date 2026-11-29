import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { PortalAuthService } from '../portal/portal-auth.service';

/**
 * Staff API: redirects to the staff login on 401 and to the password page when a change is required; reloads the
 * permissions on 403. Member area API (/portal/): the same, towards the member login and password pages.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const portal = inject(PortalAuthService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse)) return throwError(() => err);
      if (req.url.includes('/portal/')) {
        if (req.url.includes('/portal/login')) return throwError(() => err);
        // without a loaded session, the route guards already send the visitor to the login page
        if (err.status === 401 && portal.me()) {
          portal.clear();
          router.navigateByUrl('/connexion');
        } else if (err.status === 403 && err.error?.code === 'MUST_CHANGE_PASSWORD') {
          router.navigateByUrl('/espace/mot-de-passe');
        }
      } else if (!req.url.includes('/auth/login') && !req.url.includes('/auth/me')) {
        if (err.status === 401) {
          auth.clear();
          router.navigateByUrl('/gestion');
        } else if (err.status === 403 && err.error?.code === 'MUST_CHANGE_PASSWORD') {
          router.navigateByUrl('/mot-de-passe');
        } else if (err.status === 403) {
          // the role may have been edited meanwhile: the menu follows the current permissions
          auth.refresh().catch(() => undefined);
        }
      }
      return throwError(() => err);
    }),
  );
};
