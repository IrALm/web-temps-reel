import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'KitchUp · La cuisine connectée',
    loadComponent: () => import('./features/landing/landing.component').then((m) => m.LandingComponent),
  },
  {
    path: 'login',
    title: 'Connexion · KitchUp',
    loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'orders',
    title: 'Commandes · KitchUp',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/orders/orders-board.component').then((m) => m.OrdersBoardComponent),
  },
  {
    path: 'tableau-de-bord',
    title: 'Tableau de bord · KitchUp',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'salle',
    title: 'Salle · KitchUp',
    canActivate: [authGuard],
    loadComponent: () => import('./features/floor/floor.component').then((m) => m.FloorComponent),
  },
  {
    path: 'chat',
    title: "Chat d'équipe · KitchUp",
    canActivate: [authGuard],
    loadComponent: () => import('./features/chat/chat.component').then((m) => m.ChatComponent),
  },
  {
    path: 'reglages',
    title: 'Réglages · KitchUp',
    canActivate: [authGuard],
    loadComponent: () => import('./features/settings/settings.component').then((m) => m.SettingsComponent),
  },
  { path: '**', redirectTo: 'orders' },
];
